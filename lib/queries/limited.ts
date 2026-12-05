import { queryWithSettings } from 'lib/storage/pg';

// Queries for public, unauthenticated callers (the MCP tools) run with a
// statement timeout, so one expensive request can't tie up the database.
// The slowest legitimate MCP query measured well under a second.
export const STATEMENT_TIMEOUT = '8s';

// Postgres's error code for a statement cancelled by statement_timeout.
export const QUERY_CANCELED = '57014';

export const queryLimited = (expr: string, values?: unknown[]) =>
  queryWithSettings({ statement_timeout: STATEMENT_TIMEOUT }, expr, values);
