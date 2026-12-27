# Security and privacy

The viewer is a single HTML file. It processes selected inputs locally, has no telemetry and disallows network connections via CSP. Opening the hosted version still contacts GitHub Pages. For sensitive data, verify the release checksum and use the downloaded file in a trusted isolated browser profile. Never publish personal transcripts in issues.

Imported transcripts and visible raw output can contain private prompts, source code, file paths, credentials and parameter values. Saving is opt-in, unencrypted IndexedDB on the current origin. Other pages and scripts on the same origin can access it. Remove a saved run inside the app or clear site data. Deletion does not remove other copies, backups or files. Draft edits are tab-only. Exports omit raw inputs by default but disclose activity patterns, counts and numeric record IDs. Review edited Markdown manually.

The CLI reads only explicit input files. The optional Claude hook reads the transcript path supplied by a trusted host. Never use untrusted hook requests, paths or settings. A timeout, missing record or unexpected input should leave the normal host policy in place. This is a productivity aid, never an access-control mechanism. Concurrent file changes, unobserved writes and legitimate polling can defeat matching. No process is terminated. No provider token is needed.

Please report bugs with synthetic minimal reproductions. Keep security-sensitive details private.
