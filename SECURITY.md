# Security

Please don't open a public issue for a security problem.

[Report it privately on GitHub](https://github.com/kushal-byte/STAROX-teamspace/security/advisories/new). Say what you found, how to repeat it, and what someone could do with it. Leave out real people's data.

Fixes go into the latest version on `main`, so keep your copy up to date.

## If you run your own copy

- Keep `.env` private. If a key leaks, replace it with whoever issued it.
- Put the web app and the API behind HTTPS.
- Don't expose the database port to the internet.
- Back up the `mongo` volume.
