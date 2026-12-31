# Contributing

Bug reports, ideas, fixes and better words are all welcome.

## Good first things to do

- Run it and tell us where setup confused you.
- Fix something small that annoyed you.
- For anything bigger, open an issue first so we can agree on the shape.

## Set up

You need Node 22 and MongoDB. Copy `.env.example` to `.env`, add your own [Clerk test keys](README.md#get-your-keys), then:

```bash
npm run setup
npm run dev
```

## Before you open a pull request

```bash
npm run typecheck
npm run lint --prefix frontend
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/teamspace_test npm test
```

Use a separate test database, never one with real data.

- Keep it small: one change per pull request.
- Match the code around you.
- Added an API route? `test/db/access.test.ts` calls every route signed out and as an outsider. If it fails, the route is missing a permission check.
- Never commit `.env`, keys or real people's data.

## License

By contributing, you agree that your work is released under this project's license, [AGPL-3.0](LICENSE).
