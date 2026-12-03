// @license
// Copyright (c) 2025 Rljson
//
// Use of this source code is governed by terms that can be
// found in the LICENSE file in the root of this package.

import { Json } from '@rljson/json';
import { Rljson } from '@rljson/rljson';

import {
  DecomposeChart,
  DecomposeChartComponentPropertyDef,
} from './converter.ts';
import { componentsName, pluralize } from './names.ts';

// #############################################################################
/** What `toJson` reads: the Rljson and a lookup of its rows by hash. */
interface ToJsonContext {
  readonly rljson: Rljson;
  /** The rows of each table by their hash, built when a table is first read */
  readonly rowsByHash: Map<string, Map<string, any>>;
}

/** The items of one type, in the order of its slice ids. */
interface DecomposedType {
  readonly ids: Array<string | number>;
  readonly items: Json[];
}

type ComponentProperty = string | DecomposeChartComponentPropertyDef;

// .............................................................................
/**
 * Gives a row of a table by its hash.
 * @param context - The context
 * @param table - The key of the table
 * @param hash - The hash of the row
 */
const rowOf = (
  context: ToJsonContext,
  table: string,
  hash: string | undefined,
): any => {
  let rows = context.rowsByHash.get(table);
  if (!rows) {
    rows = new Map();
    for (const row of (context.rljson[table] as any)?._data ?? []) {
      rows.set(row._hash, row);
    }
    context.rowsByHash.set(table, rows);
  }
  return hash === undefined ? undefined : rows.get(hash);
};

// .............................................................................
/**
 * Removes the hashes `fromJson` adds to every object of a value.
 * @param value - The value of a component row
 */
const withoutHashes = (value: any): any => {
  if (Array.isArray(value)) return value.map(withoutHashes);
  if (typeof value !== 'object' || value === null) return value;
  const result: Json = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key !== '_hash') result[key] = withoutHashes(entry);
  }
  return result;
};

// .............................................................................
const setPath = (item: any, path: string, value: unknown): void => {
  const keys = path.split('/');
  let current = item;
  for (const key of keys.slice(0, -1)) {
    current = current[key] ??= {};
  }
  current[keys[keys.length - 1]] = value;
};

const getPath = (item: any, path: string): unknown =>
  path.split('/').reduce((current, key) => current?.[key], item);

// .............................................................................
/**
 * The row of a component for each slice id. The layer of the component maps
 * a slice id to a row; a component without a layer (`_skipLayerCreation`)
 * is reached through the row of the component that holds it.
 * @param context - The context
 * @param cake - The cake of the type
 * @param table - The key of the components table
 * @param ids - The slice ids
 * @param parentRows - The rows of the component that holds this one
 */
const componentRows = (
  context: ToJsonContext,
  cake: any,
  table: string,
  ids: Array<string | number>,
  parentRows?: any[],
): any[] => {
  const layerName = table + 'Layer';
  const layerHash = cake.layers[layerName];
  if (layerHash === undefined) {
    return ids.map((_, index) =>
      rowOf(context, table, parentRows?.[index]?.[table]),
    );
  }
  const add = rowOf(context, layerName, layerHash)?.add ?? {};
  return ids.map((id) => rowOf(context, table, add[String(id)]));
};

// .............................................................................
/**
 * Writes the properties of one component of every item.
 * @param context - The context
 * @param cake - The cake of the type
 * @param typeName - The name of the type
 * @param key - The name of the component in the chart
 * @param properties - The properties of the component, or nested components
 * @param ids - The slice ids
 * @param items - The items
 * @param parentRows - The rows of the component that holds this one
 */
const fillComponent = (
  context: ToJsonContext,
  cake: any,
  typeName: string,
  key: string,
  properties: unknown,
  ids: Array<string | number>,
  items: Json[],
  parentRows?: any[],
): void => {
  const table = componentsName(key, typeName);
  const rows = componentRows(context, cake, table, ids, parentRows);

  if (!Array.isArray(properties)) {
    for (const [subKey, subProperties] of Object.entries(
      properties as Json,
    )) {
      fillComponent(
        context,
        cake,
        typeName,
        subKey,
        subProperties,
        ids,
        items,
        rows,
      );
    }
    return;
  }

  for (const property of properties as ComponentProperty[]) {
    const { origin, destination } =
      typeof property === 'string'
        ? { origin: property, destination: undefined }
        : property;
    // References to the items of sub-types are rebuilt from the sub-types
    if (origin.includes('@')) continue;
    const column = destination ?? origin.split('/').pop()!;
    rows.forEach((row, index) => {
      if (row?.[column] === undefined) return;
      setPath(items[index], origin, withoutHashes(row[column]));
    });
  }
};

// .............................................................................
const decompose = (
  context: ToJsonContext,
  chart: DecomposeChart,
): DecomposedType => {
  const typeName = chart._name ?? '';
  const cakeName = typeName ? typeName.toLowerCase() + 'Cake' : 'cake';
  const cake = (context.rljson[cakeName] as any)?._data?.[0];
  if (!cake) throw new Error(`The cake table "${cakeName}" has no cake.`);

  const ids: Array<string | number> =
    rowOf(context, cake.sliceIdsTable, cake.sliceIdsRow)?.add ?? [];
  const items: Json[] = ids.map(() => ({}));

  for (const [key, properties] of Object.entries(chart)) {
    if (key.startsWith('_')) continue;
    fillComponent(context, cake, typeName, key, properties, ids, items);
  }

  // The items of the sub-types are held by a relation table of this type
  for (const subType of chart._types ?? []) {
    const subName = subType._name as string;
    const relation = `${typeName.toLowerCase()}${pluralize(subName)}`;
    // A sub-type without items has no tables
    if (cake.layers[relation + 'Layer'] === undefined) continue;

    const nested = decompose(context, subType);
    const nestedById = new Map(
      nested.ids.map((id, index) => [String(id), nested.items[index]]),
    );
    const column = pluralize(subName.toLowerCase());
    componentRows(context, cake, relation, ids).forEach((row, index) => {
      const children: Json[] = [];
      for (const reference of row?.[column] ?? []) {
        for (const id of reference.sliceIds) {
          children.push(nestedById.get(String(id)) as Json);
        }
      }
      if (children.length === 0) return;
      setPath(
        items[index],
        subType._path as string,
        subType._single ? children[0] : children,
      );
    });
  }

  // The slice id is not a component: it comes back as the property it was
  // read from
  if (typeof chart._sliceId === 'string') {
    const path = chart._sliceId;
    items.forEach((item, index) => {
      if (getPath(item, path) === undefined) setPath(item, path, ids[index]);
    });
  }

  return { ids, items };
};

// #############################################################################
/**
 * Converts an Rljson made by `fromJson` back into the JSON it was made from.
 *
 * Only what the chart reads comes back: properties the chart does not name,
 * and values `fromJson` leaves out (`0`, `false`, `''` unless `keepFalsy`
 * is set), are missing. A slice id that was computed from several properties
 * or from the content cannot come back as a property. A `_path` holds a list
 * unless the sub-type is marked `_single`.
 * @param rljson - The Rljson
 * @param chart - The chart the Rljson was made with
 * @returns The items of the root type, in the order of their slice ids
 */
export const toJson = (rljson: Rljson, chart: DecomposeChart): Json[] =>
  decompose({ rljson, rowsByHash: new Map() }, chart).items;
