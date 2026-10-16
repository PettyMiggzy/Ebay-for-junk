// Loaded before every test file (see the test script in package.json): the tests post pictures by https address for convenience.
// The real site only accepts pictures uploaded to it (REMOTE_PHOTOS_OK in api/_lib/service.ts).
process.env.ALLOW_REMOTE_PHOTOS = '1'
