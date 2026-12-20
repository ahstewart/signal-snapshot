import React, { useEffect, useState } from 'react';
import { Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Typography } from '@mui/material';
import type { MergeCandidate } from '../core/merge';

interface MergeDialogProps {
  open: boolean;
  suggestions: MergeCandidate[];
  autoMerged: MergeCandidate[];
  onDone: (accepted: MergeCandidate[]) => void;
}

const fmtRange = ([a, b]: [number | null, number | null]) =>
  a == null || b == null ? '–' : `${new Date(a).toLocaleDateString()} – ${new Date(b).toLocaleDateString()}`;

/** Asks the user to confirm likely-same group chats found in different sources. */
const MergeDialog: React.FC<MergeDialogProps> = ({ open, suggestions, autoMerged, onDone }) => {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setChecked(Object.fromEntries(suggestions.map((s) => [s.fromId, s.sameTitle && s.memberSimilarity >= 0.8])));
  }, [suggestions]);

  return (
    <Dialog open={open} maxWidth="sm" fullWidth>
      <DialogTitle>Same chat in more than one source?</DialogTitle>
      <DialogContent>
        {autoMerged.length > 0 && (
          <Typography variant="body2" sx={{ mb: 2 }}>
            Merged automatically (they share messages): {autoMerged.map((m) => m.intoName).join(', ')}.
          </Typography>
        )}
        {suggestions.length > 0 && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              These group chats look alike but share no messages, which is normal when exports come from different
              devices or time periods. Tick the ones that are the same chat.
            </Typography>
            <Stack spacing={1.5}>
              {suggestions.map((s) => (
                <FormControlLabel
                  key={s.fromId}
                  control={<Checkbox checked={!!checked[s.fromId]} onChange={(e) => setChecked((c) => ({ ...c, [s.fromId]: e.target.checked }))} />}
                  label={
                    <span>
                      <b>{s.fromName}</b> ({fmtRange(s.fromRange)}) ↔ <b>{s.intoName}</b> ({fmtRange(s.intoRange)})
                      <Typography variant="caption" display="block" color="text.secondary">
                        {Math.round(s.memberSimilarity * 100)}% same members{s.sameTitle ? ', same name' : ''}
                      </Typography>
                    </span>
                  }
                />
              ))}
            </Stack>
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={() => onDone([])}>Keep separate</Button>
        <Button variant="contained" onClick={() => onDone(suggestions.filter((s) => checked[s.fromId]))}>
          {suggestions.length ? 'Merge selected' : 'OK'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default MergeDialog;
