# Published snapshots

Encrypted Wrapped snapshots (`<id>.snap`) made with **Create Wrapped → Create encrypted link** go here.
They are AES-256-GCM encrypted; the key lives only in the share link's `#` fragment, which browsers never
send to the server. Without the link, a `.snap` file is unreadable.

Deploying copies this folder to `build/snapshots/`, served at `<site>/snapshots/<id>.snap` (e.g. `https://ahstewart.github.io/signal-snapshot/snapshots/<id>.snap`).
