import React from 'react';
import { Box, Button, Divider, Grid, MenuItem, Stack, TextField, Typography } from '@mui/material';
import type { PersonaPick, SnapshotBundle } from '../core/snapshot/types';
import { ANIMALS, UNITS, isImageDataUrl, type CatalogEntry, type PersonaOverride, type PickOverride } from './personas';

/** Square-crops and shrinks an uploaded picture to a small JPEG data: URL, entirely in the browser. */
export async function toPortrait(file: File, size = 360): Promise<string> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const s = Math.max(size / bmp.width, size / bmp.height);
  canvas.getContext('2d')!.drawImage(bmp, (size - bmp.width * s) / 2, (size - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
  bmp.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

const Thumb: React.FC<{ pick: PersonaPick }> = ({ pick }) => (
  <Box
    sx={{
      flex: '0 0 auto',
      width: 56,
      height: 56,
      borderRadius: '50%',
      overflow: 'hidden',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      fontSize: '2rem',
      background: `radial-gradient(circle at 35% 30%, ${pick.colors?.[1] ?? '#8e54e9'}, ${pick.colors?.[0] ?? '#4776e6'})`,
    }}
  >
    {isImageDataUrl(pick.image) ? <Box component="img" src={pick.image} alt="" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : pick.emoji}
  </Box>
);

const PickEditor: React.FC<{
  label: string;
  person: string;
  catalog: CatalogEntry[];
  pick: PersonaPick;
  override: PickOverride | undefined;
  holders: Map<string, string[]>;
  onChange: (next: PickOverride | undefined) => void;
  onError: (message: string) => void;
}> = ({ label, person, catalog, pick, override, holders, onChange, onError }) => (
  <Stack spacing={1}>
    <Stack direction="row" spacing={1.5} alignItems="center">
      <Thumb pick={pick} />
      <TextField
        select
        fullWidth
        size="small"
        label={label}
        value={pick.id ?? ''}
        // A new pick gets its own name and blurb; an uploaded picture stays.
        onChange={(e) => onChange({ pick: e.target.value, ...(override?.image ? { image: override.image } : {}) })}
        inputProps={{ 'aria-label': `${label} for ${person}` }}
      >
        {catalog.map((e) => {
          const others = (holders.get(e.id) ?? []).filter((n) => n !== person);
          return (
            <MenuItem key={e.id} value={e.id}>
              {e.emoji} {e.name}
              {others.length ? <Typography component="span" variant="body2" color="text.secondary">&nbsp;({others.join(', ')})</Typography> : null}
            </MenuItem>
          );
        })}
      </TextField>
    </Stack>
    <Stack direction="row" spacing={1}>
      <TextField
        size="small"
        fullWidth
        label="Name"
        value={override?.name ?? pick.name}
        placeholder={catalog.find((e) => e.id === pick.id)?.name}
        onChange={(e) => onChange({ ...override, name: e.target.value })}
      />
      <TextField size="small" label="Emoji" value={override?.emoji ?? pick.emoji} onChange={(e) => onChange({ ...override, emoji: e.target.value })} sx={{ width: 90, flexShrink: 0 }} />
    </Stack>
    <TextField size="small" multiline minRows={2} label="Why" value={override?.blurb ?? pick.blurb} onChange={(e) => onChange({ ...override, blurb: e.target.value })} />
    <Stack direction="row" spacing={1}>
      <Button size="small" component="label" sx={{ textTransform: 'none' }}>
        {override?.image ? 'Replace picture' : 'Use my own picture'}
        <input
          hidden
          type="file"
          accept="image/*"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              onChange({ ...override, image: await toPortrait(file) });
            } catch {
              onError("That picture couldn't be read. Try a JPEG or PNG.");
            }
          }}
        />
      </Button>
      {override?.image && (
        <Button size="small" color="inherit" sx={{ textTransform: 'none' }} onClick={() => onChange({ ...override, image: undefined })}>
          Remove picture
        </Button>
      )}
    </Stack>
  </Stack>
);

/** Body parts have no catalog: the creator (or the local personality script) writes them. */
const BodyPartEditor: React.FC<{ person: string; pick?: PersonaPick; override: PickOverride | undefined; onChange: (next: PickOverride) => void }> = ({
  person,
  pick,
  override,
  onChange,
}) => (
  <Stack spacing={1}>
    <Stack direction="row" spacing={1.5} alignItems="center">
      {pick ? <Thumb pick={pick} /> : null}
      <Typography variant="body2" color="text.secondary">
        Body part: if the group chat were one body, which part is {person}? Leave empty for none.
      </Typography>
    </Stack>
    <Stack direction="row" spacing={1}>
      <TextField
        size="small"
        fullWidth
        label="Body part"
        value={override?.name ?? ''}
        onChange={(e) => onChange({ ...override, name: e.target.value })}
        inputProps={{ 'aria-label': `Body part for ${person}` }}
      />
      <TextField size="small" label="Emoji" placeholder="🦴" value={override?.emoji ?? ''} onChange={(e) => onChange({ ...override, emoji: e.target.value })} sx={{ width: 90, flexShrink: 0 }} />
    </Stack>
    <TextField size="small" multiline minRows={2} label="Why" value={override?.blurb ?? ''} onChange={(e) => onChange({ ...override, blurb: e.target.value })} />
  </Stack>
);

/**
 * Review and edit everyone's spirit unit, animal doppelgänger and words of wisdom. `bundle` already has
 * `personas` applied; edits are keyed by real person id so they survive rebuilding the snapshot.
 */
const PersonaEditor: React.FC<{
  bundle: SnapshotBundle;
  realIdByPersonId: Record<string, string>;
  overrides: Record<string, PersonaOverride>;
  onChange: (realId: string, next: PersonaOverride) => void;
  onError: (message: string) => void;
}> = ({ bundle, realIdByPersonId, overrides, onChange, onError }) => {
  const holders = (kind: 'unit' | 'animal') => {
    const m = new Map<string, string[]>();
    for (const p of bundle.people) {
      const id = bundle.personas?.[p.id]?.[kind]?.id;
      if (id) m.set(id, [...(m.get(id) ?? []), p.name]);
    }
    return m;
  };
  const unitHolders = holders('unit');
  const animalHolders = holders('animal');
  return (
    <Stack spacing={2} divider={<Divider flexItem />} sx={{ mt: 2 }}>
      {bundle.people.map((p) => {
        const persona = bundle.personas?.[p.id];
        const realId = realIdByPersonId[p.id];
        if (!persona || !realId) return null;
        const ov = overrides[realId] ?? {};
        const update = (patch: Partial<PersonaOverride>) => onChange(realId, { ...ov, ...patch });
        return (
          <Box key={p.id} data-testid="persona-row">
            <Typography sx={{ fontWeight: 800, mb: 1 }}>{p.name}</Typography>
            <Grid container spacing={2}>
              <Grid item xs={12} md={3}>
                {persona.unit && (
                  <PickEditor label="Spirit unit" person={p.name} catalog={UNITS} pick={persona.unit} override={ov.unit} holders={unitHolders} onChange={(unit) => update({ unit })} onError={onError} />
                )}
              </Grid>
              <Grid item xs={12} md={3}>
                <BodyPartEditor person={p.name} pick={persona.bodyPart} override={ov.bodyPart} onChange={(bodyPart) => update({ bodyPart })} />
              </Grid>
              <Grid item xs={12} md={3}>
                {persona.animal && (
                  <PickEditor
                    label="Animal doppelgänger"
                    person={p.name}
                    catalog={ANIMALS}
                    pick={persona.animal}
                    override={ov.animal}
                    holders={animalHolders}
                    onChange={(animal) => update({ animal })}
                    onError={onError}
                  />
                )}
              </Grid>
              <Grid item xs={12} md={3}>
                <TextField
                  fullWidth
                  multiline
                  minRows={4}
                  size="small"
                  label="Words of wisdom"
                  value={ov.wisdom ?? persona.wisdom ?? ''}
                  onChange={(e) => update({ wisdom: e.target.value })}
                />
              </Grid>
            </Grid>
          </Box>
        );
      })}
    </Stack>
  );
};

export default PersonaEditor;
