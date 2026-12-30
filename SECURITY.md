# Security policy

## Supported versions

The latest released minor version receives security fixes. At this time that is `0.1.x`.

## Reporting a vulnerability

Please do **not** open a public issue for a security problem. Use GitHub's private vulnerability reporting on this repository (Security → Report a vulnerability) or contact the maintainers directly. Include:

- affected version and component;
- DSH version and OS;
- steps to reproduce or a proof of concept;
- impact and any suggested mitigation.

We will acknowledge the report, investigate, and coordinate a fix and disclosure timeline with you.

## What this repository contains

- Bundles run as DSH Host plugins inside your profile and can read/write files under your DSH home and workspace, as any installed plugin can. Install only bundles you trust and review the code you run.
- The kit stores no credentials. It reads `DSH_HOME`, `DSH_KNOWLEDGE_ROOT` and `DSH_SKILLS_ROOT` to locate the ledger and skills.
- The knowledge distiller writes skills to your skills directory. Treat learned skills as you would treat any other local file.
- Campaign RUNSTATE files live under `<workspace>/.dsh/longrun/`. Do not commit them.

## Secrets and privacy

Never include API keys, tokens, credentials, personal paths or private campaign data in issues, pull requests or committed files. The repository's hygiene check (`node tools/check-repo-hygiene.mjs`) is a best-effort guard, not a substitute for review.
