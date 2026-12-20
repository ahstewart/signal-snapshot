import React, { useRef, useState } from 'react';
import { Box, Button, Link, Paper, Typography } from '@mui/material';
import { filesFromDrop } from '../utils/pickSource';

interface ImportPanelProps {
  onFiles: (files: File[], folderName?: string) => void;
  compact?: boolean;
}

const ACCEPT = '.jsonl,.sqlite,.sqlite3,.db';

/**
 * Drop zone for a Signal export folder, its main.jsonl, or a decrypted Desktop database.
 * Deliberately no folder picker: Chrome's directory input shows an "upload N files to this site?"
 * prompt, which is misleading for a tool that never uploads anything.
 */
const ImportPanel: React.FC<ImportPanelProps> = ({ onFiles, compact }) => {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <Paper
      data-testid="import-panel"
      variant="outlined"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setOver(false);
        const { files, folderName } = await filesFromDrop(e.dataTransfer);
        onFiles(files, folderName);
      }}
      sx={{
        p: compact ? 2 : { xs: 3, md: 5 },
        textAlign: 'center',
        borderStyle: 'dashed',
        borderWidth: 2,
        borderColor: over ? 'primary.main' : 'divider',
        bgcolor: over ? 'rgba(25,118,210,0.06)' : 'background.paper',
        maxWidth: 760,
        mx: 'auto',
      }}
    >
      <Typography variant={compact ? 'subtitle1' : 'h5'} sx={{ fontWeight: 700, mb: 1 }}>
        Drop your Signal export folder here
      </Typography>
      {!compact && (
        <Box sx={{ textAlign: 'left', maxWidth: 560, mx: 'auto', my: 2, color: 'text.secondary' }}>
          <Typography variant="body2" component="ol" sx={{ pl: 2, m: 0, '& li': { mb: 0.5 } }}>
            <li>
              In Signal (desktop or phone): <b>Settings → Chats → Export chat history</b>. Exporting without media is
              faster and is all this tool needs.
            </li>
            <li>
              Drag the exported folder onto this box, or pick the <code>main.jsonl</code> file inside it.
            </li>
            <li>Have exports from more than one device? Add them one after another; overlapping chats are merged.</li>
          </Typography>
        </Box>
      )}
      <Button variant="contained" onClick={() => input.current?.click()} sx={{ mt: 1, textTransform: 'none' }}>
        Choose main.jsonl…
      </Button>
      <input
        ref={input}
        id="db-upload"
        type="file"
        accept={ACCEPT}
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
      <Typography variant="caption" display="block" color="text.secondary" sx={{ mt: 2 }}>
        Everything is processed in this browser tab. Nothing is uploaded. Advanced: a decrypted Signal Desktop database
        (<code>db.sqlite</code>) also works; see{' '}
        <Link href="https://github.com/ahstewart/signal-decrypt" target="_blank" rel="noopener noreferrer">
          signal-decrypt
        </Link>
        .
      </Typography>
    </Paper>
  );
};

export default ImportPanel;
