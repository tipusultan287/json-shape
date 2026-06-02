# JSON Shape

JSON Shape turns sample JSON into readable TypeScript types, JSON Schema, or
Markdown documentation tables.

It is useful when documenting APIs, exploring webhook payloads, or turning messy
sample responses into a starting point for typed code.

## Features

- Reads JSON from a file or standard input.
- Infers nested objects and arrays.
- Marks properties optional when they are missing in some sample objects.
- Outputs TypeScript, JSON Schema, or Markdown tables.
- Has no runtime dependencies.

## Install

```sh
npm install -g @tipusultan287/json-shape
```

Or run from source:

```sh
npm install
npm run build
node dist/cli.js sample.json
```

## Usage

```sh
json-shape sample.json
json-shape sample.json --name User
json-shape sample.json --format schema
json-shape sample.json --format table
cat sample.json | json-shape --name Webhook
```

## Development

```sh
npm install
npm test
```

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).
