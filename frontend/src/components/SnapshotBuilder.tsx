import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
  Tooltip,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { Close as CloseIcon, Delete as DeleteIcon, Star as StarIcon, StarBorder as StarBorderIcon } from '@mui/icons-material';
import { defaultFeaturedAwards, MAX_FEATURED_AWARDS } from '../core/snapshot/featured';
import type { BuiltSnapshot, SnapshotOptions } from '../core/snapshot/build';
import { encodeSnapshotFile, encryptSnapshot, newSnapshotId } from '../core/snapshot/codec';
import type { Award, Conversation, CustomAwardDef, Filters, PointRule, User } from '../core/types';
import { SnapshotView } from '../viewer/SnapshotViewer';
import { assignPersonas, type PersonaOverride, type PickOverride } from './personas';
import { snapshotYear } from '../viewer/storyCards';
import type { SnapshotBundle } from '../core/snapshot/types';
import PersonaEditor from './PersonaEditor';
import { awardAmount } from '../utils/awardText';
import { getAnalyticsClient } from '../worker/client';
import { PageHeader } from './PageHeader';

interface Props {
  conversations: Conversation[];
  filters: Filters;
  periodLabel: string;
  defaultConversationIds: string[];
}

/** A custom award as edited here and stored in settings files. 'points' awards only come from a file (their rules). */
type CustomAwardDraft = {
  title: string;
  type: CustomAwardDef['type'];
  values?: string;
  description?: string;
  suffix?: string;
  rules?: PointRule[];
};

interface BuilderSettings {
  version: 1;
  title: string;
  subtitle: string;
  nameOverrides: Record<string, string>;
  blurbs: Record<string, string>;
  customAwards: CustomAwardDraft[];
  disabledAwards: string[];
  includePopularMessages: boolean;
  excludedPopularMessages: string[];
  includeSignatureWords?: boolean;
  excludedWords?: string[];
  /** Real person ids left out completely, as if they had never been in the chat. */
  excludedPeople?: string[];
  /** Real person id -> IANA zone, for people who live elsewhere: their hours and days are counted in it. */
  personTimeZones?: Record<string, string>;
  /** Title of the quiz score card. */
  quizTitle?: string;
  /** Partner-in-crime duos, one per person in order: ["Bonnie", "Clyde"]. */
  duos?: [string, string][];
  /** Award key -> renamed title/description for this Wrapped. */
  awardOverrides?: Record<string, { title?: string; description?: string }>;
  /** Awards with their own story card (max 10). Unset: the default pick. */
  featuredAwards?: string[];
  /** Spirit units, animals and wisdom. Edits are keyed by real person id. */
  personas?: { enabled: boolean; seed?: number; overrides: Record<string, PersonaOverride> };
}

type AwardOverrides = NonNullable<BuilderSettings['awardOverrides']>;

/** Every IANA zone the browser knows, for people who live elsewhere. */
const TIME_ZONES: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];

/**
 * The owner's own award names: src/local/award-names.json ({ awardKey: { title, description } }), gitignored
 * so group in-jokes never reach the public repo. Missing on other machines, where this is {}.
 */
const LOCAL_AWARD_NAMES: AwardOverrides =
  Object.values(import.meta.glob<{ default: AwardOverrides }>('../local/award-names.json', { eager: true }))[0]?.default ?? {};

/**
 * More of the owner's defaults: src/local/wrapped-extras.json,
 * { quizTitle?, duos?: [["Bonnie", "Clyde"], …], disabledAwards?: ["award_key", …] }.
 * Each person gets the next duo, so their partner in crime reads "the Clyde to <name>'s Bonnie".
 * disabledAwards start unticked (left out of the Wrapped); they can still be ticked back in.
 */
type LocalExtras = { quizTitle?: string; duos?: [string, string][]; disabledAwards?: string[] };
const LOCAL_EXTRAS: LocalExtras =
  Object.values(import.meta.glob<{ default: LocalExtras }>('../local/wrapped-extras.json', { eager: true }))[0]?.default ?? {};

/**
 * The owner's own custom awards: src/local/custom-awards.json ([{ title, type, values, description?, suffix? }],
 * the same shape as the custom award editor), gitignored like the award names. 'points' awards have `rules`
 * (see PointRule) instead of `values` and can only come from a file. They start every Wrapped and are added
 * to loaded settings that don't already have an award with the same title.
 */
const LOCAL_CUSTOM_AWARDS: CustomAwardDraft[] =
  Object.values(import.meta.glob<{ default: CustomAwardDraft[] }>('../local/custom-awards.json', { eager: true }))[0]?.default ?? [];
const withLocalCustomAwards = (list: CustomAwardDraft[]) => [
  ...list,
  ...LOCAL_CUSTOM_AWARDS.filter((l) => !list.some((a) => a.title.trim().toLowerCase() === l.title.trim().toLowerCase())),
];

const download = (data: BlobPart, name: string, type: string) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

/** Links made on a local copy (npm start / preview) point at the published site, where the .snap will live. */
const shareBase = () =>
  /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname) && import.meta.env.VITE_SITE_URL
    ? import.meta.env.VITE_SITE_URL
    : `${window.location.origin}${window.location.pathname}`;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'snapshot';

/** Builder for shareable "Wrapped" snapshots. Everything happens locally; exporting produces files. */
const SnapshotBuilder: React.FC<Props> = ({ conversations, filters, periodLabel, defaultConversationIds }) => {
  const [conversationIds, setConversationIds] = useState<string[]>(defaultConversationIds);
  const [settings, setSettings] = useState<BuilderSettings>({
    version: 1,
    title: '',
    subtitle: '',
    nameOverrides: {},
    blurbs: {},
    customAwards: LOCAL_CUSTOM_AWARDS.map((a) => ({ ...a })),
    disabledAwards: LOCAL_EXTRAS.disabledAwards ?? [],
    includePopularMessages: false,
    excludedPopularMessages: [],
    includeSignatureWords: false,
    excludedWords: [],
    awardOverrides: { ...LOCAL_AWARD_NAMES },
    quizTitle: LOCAL_EXTRAS.quizTitle ?? '',
    duos: LOCAL_EXTRAS.duos ?? [],
  });
  const [descOpen, setDescOpen] = useState<string[]>([]);
  const toggleFeatured = (key: string) =>
    setSettings((st) => {
      const current = (st.featuredAwards ?? defaultFeaturedAwards(awardsRef.current)).filter((k) => !st.disabledAwards.includes(k));
      return { ...st, featuredAwards: current.includes(key) ? current.filter((k) => k !== key) : [...current, key].slice(0, MAX_FEATURED_AWARDS) };
    });
  const overrideAward = (key: string, field: 'title' | 'description', value: string) =>
    setSettings((st) => ({
      ...st,
      awardOverrides: { ...st.awardOverrides, [key]: { ...st.awardOverrides?.[key], [field]: value } },
    }));
  const set = <K extends keyof BuilderSettings>(k: K, v: BuilderSettings[K]) => setSettings((s) => ({ ...s, [k]: v }));
  const [people, setPeople] = useState<User[]>([]);
  const [awards, setAwards] = useState<Record<string, Award>>({});
  const awardsRef = React.useRef(awards);
  awardsRef.current = awards;
  const [built, setBuilt] = useState<BuiltSnapshot | null>(null);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; file: string } | null>(null);

  const excludedKey = [...(settings.excludedPeople ?? [])].sort().join(',');
  const excludedPeople = useMemo(() => (excludedKey ? excludedKey.split(',') : []), [excludedKey]);
  const toggleExcluded = (id: string, exclude: boolean) =>
    set('excludedPeople', exclude ? [...excludedPeople, id] : excludedPeople.filter((x) => x !== id));
  const zonesKey = JSON.stringify(
    Object.entries(settings.personTimeZones ?? {})
      .filter(([, z]) => z && z !== filters.timeZone)
      .sort(),
  );
  const scope: Filters = useMemo(() => {
    const own = Object.fromEntries(JSON.parse(zonesKey) as [string, string][]);
    return { ...filters, conversationIds, ...(Object.keys(own).length ? { personTimeZones: own } : {}) };
  }, [filters, conversationIds, zonesKey]);
  const setPersonZone = (id: string, zone: string | null) => {
    const next = { ...(settings.personTimeZones ?? {}) };
    if (zone && zone !== filters.timeZone) next[id] = zone;
    else delete next[id];
    set('personTimeZones', next);
  };
  const defaultTitle = useMemo(() => {
    const names = conversations.filter((c) => conversationIds.includes(c.id)).map((c) => c.name);
    return `${names[0] ?? 'Our chat'} Wrapped${periodLabel === 'All time' ? '' : ` ${periodLabel}`}`;
  }, [conversations, conversationIds, periodLabel]);

  const customAwards: CustomAwardDef[] = useMemo(
    () =>
      settings.customAwards
        .filter((a) => a.title.trim() && (a.type === 'points' ? a.rules?.length : a.values?.trim()))
        .map((a, i): CustomAwardDef => {
          const values = (a.values ?? '').split(',').map((v) => v.trim()).filter(Boolean);
          const base = {
            id: `${i + 1}-${slug(a.title)}`,
            title: a.title.trim(),
            ...(a.description?.trim() ? { description: a.description.trim() } : {}),
            ...(a.suffix?.trim() ? { suffix: a.suffix.trim() } : {}),
          };
          if (a.type === 'points') return { ...base, type: 'points', rules: a.rules ?? [] };
          return a.type === 'keyword' ? { ...base, type: 'keyword', keywords: values } : { ...base, type: a.type, emojis: values };
        }),
    [settings.customAwards],
  );

  // People and awards in scope.
  useEffect(() => {
    setBuilt(null);
    if (!conversationIds.length) {
      setPeople([]);
      setAwards({});
      return;
    }
    let cancelled = false;
    (async () => {
      const client = await getAnalyticsClient();
      const [u, a] = await Promise.all([client.users(scope), client.analytics(scope, customAwards, excludedPeople)]);
      if (cancelled) return;
      setPeople(u);
      setAwards(a.awards);
    })().catch((e) => !cancelled && setError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [scope, customAwards, conversationIds.length, excludedPeople]);

  const featured = (settings.featuredAwards ?? defaultFeaturedAwards(awards)).filter((k) => awards[k] && !settings.disabledAwards.includes(k));

  const options = (): SnapshotOptions => ({
    filters: scope,
    title: settings.title.trim() || defaultTitle,
    subtitle: settings.subtitle,
    customAwards,
    disabledAwards: settings.disabledAwards,
    nameOverrides: settings.nameOverrides,
    blurbs: settings.blurbs,
    includePopularMessages: settings.includePopularMessages,
    excludedPopularMessages: settings.excludedPopularMessages,
    includeSignatureWords: settings.includeSignatureWords,
    excludedWords: settings.excludedWords,
    excludedPeople,
    awardOverrides: settings.awardOverrides,
    featuredAwards: featured,
    quizTitle: settings.quizTitle,
    duos: settings.duos,
  });

  const build = async () => {
    setBusy(true);
    setError(null);
    try {
      const client = await getAnalyticsClient();
      const b = await client.buildSnapshot(options());
      setBuilt(b);
      return b;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  /** The bundle with spirit units, animals and wisdom applied, when they're turned on. */
  const finalize = (b: BuiltSnapshot): SnapshotBundle => {
    const ps = settings.personas;
    if (!ps?.enabled) return b.bundle;
    const overrides: Record<string, PersonaOverride> = {};
    for (const [pid, real] of Object.entries(b.realIdByPersonId)) if (ps.overrides[real]) overrides[pid] = ps.overrides[real];
    const year = snapshotYear(b.bundle);
    return { ...b.bundle, personas: assignPersonas(b.bundle, { seed: ps.seed ?? 0, overrides, nextYear: year ? String(Number(year) + 1) : undefined }) };
  };
  const finalBundle = useMemo(() => (built ? finalize(built) : null), [built, settings.personas]);
  const personas = settings.personas ?? { enabled: false, overrides: {} };
  const setPersonas = (patch: Partial<NonNullable<BuilderSettings['personas']>>) => set('personas', { ...personas, ...patch });

  const createLink = async () => {
    const b = await build();
    if (!b) return;
    const id = newSnapshotId();
    const { bytes, key } = await encryptSnapshot(finalize(b));
    download(bytes as BlobPart, `${id}.snap`, 'application/octet-stream');
    setLink({ url: `${shareBase()}#/w/${id}/${key}`, file: `${id}.snap` });
  };

  const downloadFile = async () => {
    const b = await build();
    if (!b) return;
    download((await encodeSnapshotFile(finalize(b))) as BlobPart, `${slug(b.bundle.meta.title)}.snapshot`, 'application/octet-stream');
  };

  const promptPack = async (u: User) => {
    const client = await getAnalyticsClient();
    const text = await client.personMessages(u.id, scope);
    const header =
      `Messages written by ${u.name} in ${conversations.filter((c) => conversationIds.includes(c.id)).map((c) => c.name).join(', ')} (${periodLabel}).\n` +
      `Exported locally by Signal Snapshot for you to summarise. This file contains private messages: handle it with care.\n\n`;
    download(header + text, `${slug(u.name)}-messages.txt`, 'text/plain');
  };

  const importSettings = async (file: File) => {
    try {
      // blurbsByName and personasByName (e.g. from `npm run personality`) map onto people by (overridden) name.
      const { blurbsByName, personasByName, ...raw } = JSON.parse(await file.text());
      const byName = (name: string) => people.find((p) => [p.name, settings.nameOverrides[p.id]].some((n) => n?.toLowerCase() === name.toLowerCase()));
      const unmatched = new Set<string>();
      const blurbs = { ...(raw.blurbs ?? settings.blurbs) };
      for (const [name, text] of Object.entries<string>(blurbsByName ?? {})) {
        const match = byName(name);
        if (match) blurbs[match.id] = text;
        else unmatched.add(name);
      }
      const basePersonas = raw.personas ?? settings.personas ?? { enabled: false, overrides: {} };
      const overrides: Record<string, PersonaOverride> = { ...basePersonas.overrides };
      for (const [name, v] of Object.entries<{ unit?: PickOverride; bodyPart?: PickOverride; animal?: PickOverride; wisdom?: string }>(personasByName ?? {})) {
        const match = byName(name);
        if (!match) {
          unmatched.add(name);
          continue;
        }
        const prev = overrides[match.id] ?? {};
        overrides[match.id] = {
          ...prev,
          ...(v.unit ? { unit: { ...prev.unit, ...v.unit } } : {}),
          ...(v.bodyPart ? { bodyPart: { ...prev.bodyPart, ...v.bodyPart } } : {}),
          ...(v.animal ? { animal: { ...prev.animal, ...v.animal } } : {}),
          ...(v.wisdom ? { wisdom: v.wisdom } : {}),
        };
      }
      const personas = personasByName ? { ...basePersonas, enabled: true, overrides } : raw.personas;
      setSettings((s) => ({
        ...s,
        ...raw,
        version: 1,
        blurbs,
        ...(personas ? { personas } : {}),
        customAwards: withLocalCustomAwards(raw.customAwards ?? s.customAwards),
        awardOverrides: { ...LOCAL_AWARD_NAMES, ...(raw.awardOverrides ?? s.awardOverrides) },
      }));
      if (unmatched.size) {
        setError(
          `No one in the chosen chats is called ${[...unmatched].join(', ')}, so ${unmatched.size === 1 ? 'that entry was' : 'those entries were'} skipped. Pick the chat first, or rename people to match.`,
        );
      }
    } catch {
      setError("That settings file couldn't be read.");
    }
  };

  const groups = conversations.filter((c) => (c.messageCount ?? 0) > 0);
  const quotes = built
    ? Object.entries(built.bundle.individual)
        .map(([pid, st]) => ({ realId: built.realIdByPersonId[pid], name: built.bundle.people.find((p) => p.id === pid)?.name ?? pid, text: st.mostPopularMessage?.text }))
        .filter((q) => q.text)
    : [];
  const excludedWords = settings.excludedWords ?? [];
  const wordRows = built?.bundle.words
    ? built.bundle.people
        .map((p) => ({ name: p.name, words: (built.bundle.words![p.id] ?? []).filter((w) => !excludedWords.includes(w.word)) }))
        .filter((r) => r.words.length)
    : [];

  return (
    <Box sx={{ p: { xs: 1, md: 3 } }}>
      <PageHeader title="Create a Wrapped" subtitle="Build a shareable year-in-review for a group chat. Nothing leaves this device until you send the file yourself." />
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Paper sx={{ p: { xs: 2, md: 3 }, mb: 3 }}>
        <Typography variant="h6" gutterBottom>
          1. What's in it
        </Typography>
        <Autocomplete
          multiple
          options={groups.map((c) => c.id)}
          getOptionLabel={(id) => {
            const c = groups.find((x) => x.id === id);
            return c ? `${c.name} (${(c.messageCount ?? 0).toLocaleString()})` : id;
          }}
          value={conversationIds}
          onChange={(_e, v) => setConversationIds(v)}
          renderTags={(value, getTagProps) => value.map((id, i) => <Chip {...getTagProps({ index: i })} key={id} label={groups.find((c) => c.id === id)?.name ?? id} />)}
          renderInput={(params) => <TextField {...params} label="Conversations" placeholder="Pick one or more chats" />}
        />
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Period: <b>{periodLabel}</b> (change it with the Period picker above). Times in {filters.timeZone}, except for anyone given their own time zone under People.
        </Typography>
        <Grid container spacing={2} sx={{ mt: 1 }}>
          <Grid item xs={12} md={6}>
            <TextField fullWidth label="Title" placeholder={defaultTitle} value={settings.title} onChange={(e) => set('title', e.target.value)} />
          </Grid>
          <Grid item xs={12} md={6}>
            <TextField fullWidth label="Subtitle (optional)" value={settings.subtitle} onChange={(e) => set('subtitle', e.target.value)} />
          </Grid>
          <Grid item xs={12} md={6}>
            <TextField
              fullWidth
              label="Quiz score card title"
              placeholder="How well do you know the group?"
              value={settings.quizTitle ?? ''}
              onChange={(e) => set('quizTitle', e.target.value)}
              helperText={
                settings.duos?.length
                  ? `${settings.duos.length} partner-in-crime duos from your settings file, one per person.`
                  : 'Shown after the viewer picks their name, if they answered any quizzes.'
              }
            />
          </Grid>
        </Grid>
      </Paper>

      {conversationIds.length > 0 && (
        <>
          <Paper sx={{ p: { xs: 2, md: 3 }, mb: 3 }}>
            <Typography variant="h6">2. People</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Rename anyone (profile names are used by default) and add a blurb. To draft blurbs with an AI tool of your choice, download a
              person's messages as a text file, a deliberate step outside this app's no-upload guarantee. Then paste the result back here.
              Untick someone to leave them out completely: the Wrapped is then made as if they had never been in the chat.
            </Typography>
            <Stack spacing={2} divider={<Divider flexItem />}>
              {people.map((u) => {
                const out = excludedPeople.includes(u.id);
                return (
                  <Grid container spacing={2} key={u.id} alignItems="flex-start" data-testid="person-row">
                    <Grid item xs={12} md={3}>
                      <FormControlLabel
                        sx={{ mb: 0.5 }}
                        control={<Checkbox size="small" checked={!out} onChange={(e) => toggleExcluded(u.id, !e.target.checked)} />}
                        label={<Typography sx={{ fontWeight: 700, textDecoration: out ? 'line-through' : 'none' }}>{u.name}</Typography>}
                      />
                      {out ? (
                        <Typography variant="body2" color="text.secondary">
                          Left out: none of their messages or reactions count. Their name can still appear inside other people's quoted
                          messages or signature words, so check those.
                        </Typography>
                      ) : (
                        <>
                          <TextField
                            fullWidth
                            size="small"
                            label={u.name}
                            placeholder={u.name}
                            value={settings.nameOverrides[u.id] ?? ''}
                            onChange={(e) => set('nameOverrides', { ...settings.nameOverrides, [u.id]: e.target.value })}
                          />
                          <Autocomplete
                            size="small"
                            sx={{ mt: 1.5 }}
                            options={TIME_ZONES}
                            value={settings.personTimeZones?.[u.id] ?? null}
                            onChange={(_, zone) => setPersonZone(u.id, zone)}
                            renderInput={(params) => (
                              <TextField {...params} label="Their time zone" placeholder={filters.timeZone} helperText={settings.personTimeZones?.[u.id] ? undefined : `Same as the Wrapped (${filters.timeZone})`} />
                            )}
                          />
                          <Button size="small" sx={{ mt: 0.5, textTransform: 'none' }} onClick={() => promptPack(u)}>
                            Download their messages (.txt)
                          </Button>
                        </>
                      )}
                    </Grid>
                    {!out && (
                      <Grid item xs={12} md={9}>
                        <TextField
                          fullWidth
                          multiline
                          minRows={2}
                          size="small"
                          label="Blurb (optional)"
                          value={settings.blurbs[u.id] ?? ''}
                          onChange={(e) => set('blurbs', { ...settings.blurbs, [u.id]: e.target.value })}
                        />
                      </Grid>
                    )}
                  </Grid>
                );
              })}
            </Stack>
          </Paper>

          <Paper sx={{ p: { xs: 2, md: 3 }, mb: 3 }}>
            <Typography variant="h6">3. Awards</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              Untick awards you don't want, and rename any of them for your group (type over the name). Add your group's in-jokes as
              custom awards: count messages containing words, or reactions given/received with certain emojis.
            </Typography>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="body2" color="text.secondary">
                {Object.keys(awards).filter((k) => !settings.disabledAwards.includes(k)).length} of {Object.keys(awards).length} included on the
                Explore tab. Star up to {MAX_FEATURED_AWARDS} ({featured.length} starred) to also give them their own card in the story.
              </Typography>
              <Button size="small" onClick={() => set('disabledAwards', [])}>
                Tick all
              </Button>
              <Button size="small" onClick={() => set('disabledAwards', Object.keys(awards))}>
                Untick all
              </Button>
            </Stack>
            <Grid container columnSpacing={2}>
              {Object.entries(awards).map(([key, a]) => {
                const included = !settings.disabledAwards.includes(key);
                const custom = key.startsWith('custom:');
                const o = settings.awardOverrides?.[key] ?? {};
                const showDesc = descOpen.includes(key) || !!o.description;
                return (
                  <Grid item xs={12} sm={6} key={key}>
                    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5, py: 0.75, opacity: included ? 1 : 0.5 }}>
                      <Checkbox
                        checked={included}
                        inputProps={{ 'aria-label': `Include ${a.title ?? key}` }}
                        onChange={(e) =>
                          set('disabledAwards', e.target.checked ? settings.disabledAwards.filter((k) => k !== key) : [...settings.disabledAwards, key])
                        }
                      />
                      <Tooltip title={featured.includes(key) ? 'In the story (click to remove)' : featured.length >= MAX_FEATURED_AWARDS ? `Only ${MAX_FEATURED_AWARDS} can be in the story` : 'Give it its own story card'}>
                        <span>
                          <IconButton
                            aria-label={`Feature ${a.title ?? key} in the story`}
                            aria-pressed={featured.includes(key)}
                            disabled={!included || (!featured.includes(key) && featured.length >= MAX_FEATURED_AWARDS)}
                            onClick={() => toggleFeatured(key)}
                            sx={{ color: featured.includes(key) ? '#f5a623' : undefined }}
                          >
                            {featured.includes(key) ? <StarIcon /> : <StarBorderIcon />}
                          </IconButton>
                        </span>
                      </Tooltip>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        {custom ? (
                          <Typography sx={{ mt: 1, fontWeight: 600 }}>{a.title}</Typography>
                        ) : (
                          <TextField
                            variant="standard"
                            fullWidth
                            disabled={!included}
                            value={o.title ?? ''}
                            placeholder={a.title ?? key}
                            inputProps={{ 'aria-label': `Rename ${a.title ?? key}`, style: { fontWeight: 600 } }}
                            sx={{ '& input::placeholder': { color: 'text.primary', opacity: 0.9 } }}
                            onChange={(e) => overrideAward(key, 'title', e.target.value)}
                          />
                        )}
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                          <b>{a.winner}</b> · {awardAmount(a.count, a.suffix)}
                        </Typography>
                        {!custom && included && showDesc && (
                          <TextField
                            variant="standard"
                            fullWidth
                            multiline
                            size="small"
                            value={o.description ?? ''}
                            placeholder={a.description}
                            inputProps={{ 'aria-label': `Description for ${a.title ?? key}` }}
                            onChange={(e) => overrideAward(key, 'description', e.target.value)}
                            sx={{ mt: 0.5 }}
                          />
                        )}
                        {!custom && included && !showDesc && (
                          <Button size="small" sx={{ p: 0, minWidth: 0, textTransform: 'none' }} onClick={() => setDescOpen((d) => [...d, key])}>
                            Edit description
                          </Button>
                        )}
                      </Box>
                    </Box>
                  </Grid>
                );
              })}
            </Grid>
            <Stack spacing={1} sx={{ mt: 2 }}>
              {settings.customAwards.map((a, i) => (
                <Box key={i} sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                  <TextField
                    size="small"
                    label="Award title"
                    value={a.title}
                    onChange={(e) => set('customAwards', settings.customAwards.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)))}
                  />
                  <Select
                    size="small"
                    value={a.type}
                    onChange={(e) => set('customAwards', settings.customAwards.map((x, k) => (k === i ? { ...x, type: e.target.value as CustomAwardDef['type'] } : x)))}
                  >
                    <MenuItem value="keyword">Messages containing</MenuItem>
                    <MenuItem value="reaction_given">Reactions given</MenuItem>
                    <MenuItem value="reaction_received">Reactions received</MenuItem>
                    {a.type === 'points' && <MenuItem value="points">Points formula</MenuItem>}
                  </Select>
                  {a.type === 'points' ? (
                    <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 180 }}>
                      {a.rules?.length ?? 0} scoring rules from a settings file, ranked per 100 messages
                    </Typography>
                  ) : (
                    <TextField
                      size="small"
                      sx={{ flex: 1, minWidth: 180 }}
                      label={a.type === 'keyword' ? 'Words (comma-separated)' : 'Emojis (comma-separated)'}
                      value={a.values ?? ''}
                      onChange={(e) => set('customAwards', settings.customAwards.map((x, k) => (k === i ? { ...x, values: e.target.value } : x)))}
                    />
                  )}
                  <IconButton aria-label="Remove award" onClick={() => set('customAwards', settings.customAwards.filter((_, k) => k !== i))}>
                    <DeleteIcon />
                  </IconButton>
                </Box>
              ))}
              <Box>
                <Button size="small" onClick={() => set('customAwards', [...settings.customAwards, { title: '', type: 'keyword', values: '' }])}>
                  + Add custom award
                </Button>
              </Box>
            </Stack>
          </Paper>

          <Paper sx={{ p: { xs: 2, md: 3 }, mb: 3 }}>
            <Typography variant="h6">4. Quoted messages</Typography>
            <FormControlLabel
              control={<Checkbox checked={settings.includePopularMessages} onChange={(e) => set('includePopularMessages', e.target.checked)} />}
              label="Include each person's most-reacted-to message as a quote"
            />
            {settings.includePopularMessages && (
              <Box sx={{ mt: 1 }}>
                <Button size="small" variant="outlined" onClick={build} disabled={busy}>
                  Review quotes
                </Button>
                {quotes.map((q) => (
                  <FormControlLabel
                    key={q.realId}
                    sx={{ display: 'flex', mt: 1 }}
                    control={
                      <Checkbox
                        checked={!settings.excludedPopularMessages.includes(q.realId)}
                        onChange={(e) =>
                          set(
                            'excludedPopularMessages',
                            e.target.checked ? settings.excludedPopularMessages.filter((x) => x !== q.realId) : [...settings.excludedPopularMessages, q.realId],
                          )
                        }
                      />
                    }
                    label={
                      <span>
                        <b>{q.name}:</b> "{q.text}"
                      </span>
                    }
                  />
                ))}
              </Box>
            )}
          </Paper>

          <Paper sx={{ p: { xs: 2, md: 3 }, mb: 3 }}>
            <Typography variant="h6">5. Signature words</Typography>
            <FormControlLabel
              control={<Checkbox checked={!!settings.includeSignatureWords} onChange={(e) => set('includeSignatureWords', e.target.checked)} />}
              label="Include the words each person uses more than everyone else"
            />
            {settings.includeSignatureWords && (
              <Box sx={{ mt: 1 }}>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  Words come from people's messages, so check them: remove anything private (a name, a place, an inside joke you'd rather
                  not share).
                </Typography>
                <Button size="small" variant="outlined" onClick={build} disabled={busy}>
                  Review words
                </Button>
                {wordRows.map((r) => (
                  <Box key={r.name} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mt: 1.5 }}>
                    <Typography sx={{ fontWeight: 700, mr: 1 }}>{r.name}:</Typography>
                    {r.words.map((w) => (
                      <Chip
                        key={w.word}
                        label={`${w.word} (${w.count})`}
                        onDelete={() => set('excludedWords', [...excludedWords, w.word])}
                        size="small"
                      />
                    ))}
                  </Box>
                ))}
                {excludedWords.length > 0 && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                    Removed: {excludedWords.join(', ')}{' '}
                    <Button size="small" onClick={() => set('excludedWords', [])}>
                      Restore all
                    </Button>
                  </Typography>
                )}
              </Box>
            )}
          </Paper>

          <Paper sx={{ p: { xs: 2, md: 3 }, mb: 3 }}>
            <Typography variant="h6">6. Personal cards</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              After the group cards, the story asks viewers who they are and shows them their own stats and awards. You can add a spirit
              unit, an animal doppelgänger and some words of wisdom for each person too. Each is picked by an arbitrary stat (Thursday
              messages, longest silence, reactions per message…); change anything you like.
            </Typography>
            <FormControlLabel
              control={<Checkbox checked={personas.enabled} onChange={(e) => setPersonas({ enabled: e.target.checked })} />}
              label="Add spirit units, animal doppelgängers and words of wisdom"
            />
            {personas.enabled && (
              <Box sx={{ mt: 1 }}>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  <Button size="small" variant="outlined" onClick={build} disabled={busy}>
                    {built ? 'Refresh' : 'Show assignments'}
                  </Button>
                  {built && (
                    <Button size="small" onClick={() => setPersonas({ seed: (personas.seed ?? 0) + 1 })}>
                      Reshuffle
                    </Button>
                  )}
                  {Object.keys(personas.overrides).length > 0 && (
                    <Button size="small" color="inherit" onClick={() => setPersonas({ overrides: {} })}>
                      Undo all edits
                    </Button>
                  )}
                </Stack>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                  Pictures are emoji unless you upload your own. Uploaded pictures are shrunk on this device and stored, encrypted, inside
                  the Wrapped.
                </Typography>
                {built && finalBundle && (
                  <PersonaEditor
                    bundle={finalBundle}
                    realIdByPersonId={built.realIdByPersonId}
                    overrides={personas.overrides}
                    onChange={(realId, next) => setPersonas({ overrides: { ...personas.overrides, [realId]: next } })}
                    onError={setError}
                  />
                )}
              </Box>
            )}
          </Paper>

          <Paper sx={{ p: { xs: 2, md: 3 }, mb: 3 }}>
            <Typography variant="h6">7. Preview and share</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              The snapshot holds totals, awards, rankings, names, blurbs and any quotes you included. It never holds other messages,
              phone numbers or Signal ids.
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <Button
                variant="outlined"
                disabled={busy}
                onClick={async () => {
                  if (await build()) setPreview(true);
                }}
              >
                Preview
              </Button>
              <Button variant="contained" disabled={busy} onClick={createLink}>
                Create encrypted link
              </Button>
              <Button variant="outlined" disabled={busy} onClick={downloadFile}>
                Download .snapshot file
              </Button>
              <Box sx={{ flexGrow: 1 }} />
              <Button size="small" onClick={() => download(JSON.stringify(settings, null, 2), 'wrapped-settings.json', 'application/json')}>
                Save settings
              </Button>
              <Button size="small" component="label">
                Load settings
                <input hidden type="file" accept=".json" onChange={(e) => e.target.files?.[0] && importSettings(e.target.files[0])} />
              </Button>
            </Stack>
            {link && (
              <Alert severity="success" sx={{ mt: 2 }}>
                <Typography variant="body2" sx={{ mb: 1 }}>
                  Downloaded <code>{link.file}</code>. To publish it, put it in <code>frontend/public/snapshots/</code> and deploy. Then share
                  this link inside your Signal group. The key after the last <code>/</code> is what unlocks it; it is never sent to any server.
                </Typography>
                <TextField fullWidth size="small" value={link.url} InputProps={{ readOnly: true }} onFocus={(e) => e.target.select()} />
              </Alert>
            )}
          </Paper>
        </>
      )}

      <Dialog fullScreen open={preview && !!finalBundle} onClose={() => setPreview(false)}>
        {finalBundle && (
          <SnapshotView
            bundle={finalBundle}
            banner={
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1, bgcolor: '#fff4ce', py: 0.5 }}>
                <Typography variant="body2">Preview: this is what recipients will see.</Typography>
                <IconButton size="small" aria-label="Close preview" onClick={() => setPreview(false)}>
                  <CloseIcon fontSize="small" />
                </IconButton>
              </Box>
            }
          />
        )}
      </Dialog>
    </Box>
  );
};

export default SnapshotBuilder;
