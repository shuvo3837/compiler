// Imported first by backend.test.js: the suite sends more than the production
// default of 20 compiler requests a minute from one address.
process.env.RATE_LIMIT_PER_MINUTE ??= '1000'
