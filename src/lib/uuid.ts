// The shape of a database id. Check it before an id from outside goes into a query: Postgres fails the whole read on a bad one.
// https://regex101.com/?flavor=javascript&regex=%5E%5B0-9a-f%5D%7B8%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B4%7D-%5B0-9a-f%5D%7B12%7D%24&flags=i&testString=11111111-1111-4111-8111-111111111111%0Anot-an-id
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
