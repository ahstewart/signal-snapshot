import React from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItem, ListItemText, Typography } from '@mui/material';
import type { SourceInfo } from '../core/types';
import ImportPanel from './ImportPanel';

interface SourcesDialogProps {
  open: boolean;
  sources: SourceInfo[];
  onClose: () => void;
  onAddFiles: (files: File[], folderName?: string) => void;
  onStartOver: () => void;
}

const fmt = (ms: number | null) => (ms == null ? '–' : new Date(ms).toLocaleDateString());
const KIND: Record<SourceInfo['kind'], string> = {
  'signal-json-export': 'Signal export',
  'signal-desktop-db': 'Signal Desktop database',
};

const SourcesDialog: React.FC<SourcesDialogProps> = ({ open, sources, onClose, onAddFiles, onStartOver }) => (
  <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
    <DialogTitle>Data sources</DialogTitle>
    <DialogContent>
      <List dense>
        {sources.map((s) => (
          <ListItem key={s.id} disableGutters>
            <ListItemText
              primary={s.label}
              secondary={`${KIND[s.kind]} · ${s.messageCount.toLocaleString()} messages · ${fmt(s.minSentAt)} – ${fmt(s.maxSentAt)}`}
            />
          </ListItem>
        ))}
      </List>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Add exports from other devices to fill gaps in your history. Chats that appear in several sources are merged.
      </Typography>
      <ImportPanel compact onFiles={onAddFiles} />
    </DialogContent>
    <DialogActions>
      <Button color="error" onClick={onStartOver}>
        Start over
      </Button>
      <Button onClick={onClose}>Close</Button>
    </DialogActions>
  </Dialog>
);

export default SourcesDialog;
