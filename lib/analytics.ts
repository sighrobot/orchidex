import { track as vercelTrack } from '@vercel/analytics';

// Custom events on our Vercel plan keep at most 2 properties. `track` checks
// that at compile time: an object literal with a third key is a type error.
// Use it instead of importing `track` from '@vercel/analytics'.

export const MAX_EVENT_PROPERTIES = 2;

type PropertyValue = string | number | boolean | null;

export type EventProperties = Record<string, PropertyValue>;

// true for a union of two or more members, false for one.
type IsUnion<T, U = T> = T extends unknown
  ? [U] extends [T]
    ? false
    : true
  : never;

// true if K has three or more members: removing any one leaves a union.
type MoreThanTwo<K, All = K> = K extends unknown
  ? IsUnion<Exclude<All, K>>
  : never;

// Intersected with the properties: unknown (no change) when they fit, and a
// required key nobody can supply when they don't.
type AtMostTwo<P> =
  true extends MoreThanTwo<keyof P>
    ? { 'Custom events allow at most 2 properties': never }
    : unknown;

export type TrackArgs<P extends EventProperties = EventProperties> = [
  name: string,
  properties?: P & AtMostTwo<P>,
];

export function track<P extends EventProperties>(
  ...[name, properties]: TrackArgs<P>
) {
  vercelTrack(name, properties);
}
