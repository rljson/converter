// @license
// Copyright (c) 2025 Rljson
//
// Use of this source code is governed by terms that can be
// found in the LICENSE file in the root of this package.

import { hip, hsh } from '@rljson/hash';
import { Json, JsonBasicValueType } from '@rljson/json';
import {
  Cake,
  CakesTable,
  ColumnCfg,
  ComponentRef,
  ComponentsTable,
  createCakeTableCfg,
  createEditHistoryTableCfg,
  createEditTableCfg,
  createInsertHistoryTableCfg,
  createLayerTableCfg,
  createMultiEditTableCfg,
  EditHistoryTable,
  EditsTable,
  Layer,
  LayerRef,
  LayersTable,
  MultiEditsTable,
  removeDuplicates,
  Rljson,
  SliceIdsRef,
  SliceIdsTable,
  TableCfg,
  TablesCfgTable,
} from '@rljson/rljson';

import { traverse } from 'object-traversal';

import { componentsName, pluralize, sliceIdsName } from './names.ts';

/* v8 ignore start -- @preserve */
export class Converter {
  static get example(): Converter {
    return new Converter();
  }
}
/* v8 ignore stop -- @preserve */

export type DecomposeChart = {
  _sliceId?: string | string[];
  _name?: string;
  _path?: string;
  _types?: DecomposeChart[];
  _skipLayerCreation?: string[];
  /**
   * Set on a sub-type whose `_path` holds one object instead of a list.
   * `fromJson` reads both the same way and ignores the flag; `toJson` writes
   * one object instead of a list of one.
   */
  _single?: boolean;
} & Json;

export type DecomposeChartComponentPropertyDef = {
  origin: string;
  destination: string;
  type?: JsonBasicValueType;
  /**
   * By default, a falsy source value (0, false, '') is treated the same as
   * an absent one and left out of the converted component — matching how
   * most callers use 0/false/'' to mean "not set". Set this to keep a
   * property whose value is genuinely falsy but was actually provided,
   * e.g. a numeric field where 0 is a meaningful, distinct value.
   */
  keepFalsy?: boolean;
};

// A callback fromJson() invokes periodically while building each component's
// data, so callers can surface progress for a large conversion without
// waiting for the whole result. Coverage is best-effort: it reports progress
// for the per-item work driving most of a conversion's runtime (the
// top-level components and any recursively converted nested _types), not the
// smaller, per-item reference lookups fromJson also performs while building
// those components.
export type ConvertProgress = {
  /** Component (or layer) key currently being built. */
  phase: string;
  /** Items processed so far for `phase`. */
  processed: number;
  /** Total items to process for `phase`. */
  total: number;
};

export type OnConvertProgress = (progress: ConvertProgress) => void;

// One occurrence of the "symptom" warnOnSliceIdCollision logs: two rows in
// the same component resolved to the same slice id but held different
// content, so the earlier row's data was dropped.
export type SliceIdCollision = {
  chartName?: string;
  componentKey: string;
  sliceId: string;
};

export type OnSliceIdCollision = (collision: SliceIdCollision) => void;

// One entry per component that had at least one SliceIdCollision, listing
// every distinct slice id involved — the shape findSliceIdCollisions()
// returns, grouped away from the one-collision-per-row detail fromJson()
// itself warns about.
export type SliceIdCollisionSummary = {
  chartName?: string;
  componentKey: string;
  collidingSliceIds: string[];
};

const createInsertHistoryTable = (tableKey: string): Rljson => ({
  [tableKey + 'InsertHistory']: {
    _type: 'insertHistory',
    _data: [],
  },
});

const createSliceIdsTableCfg = (type: string): TableCfg => ({
  key: sliceIdsName(type),
  type: 'sliceIds',
  columns: [
    {
      key: '_hash',
      type: 'string',
      titleLong: 'Hash',
      titleShort: 'Hash',
    },
    {
      key: 'base',
      type: 'string',
      titleLong: 'Base Slice ID',
      titleShort: 'Base',
    },
    {
      key: 'add',
      type: 'jsonArray',
      titleLong: 'Slice IDs',
      titleShort: 'IDs',
    },
    {
      key: 'remove',
      type: 'jsonArray',
      titleLong: 'Removed Slice IDs',
      titleShort: 'Removed',
    },
  ],
  isHead: false,
  isRoot: false,
  isShared: true,
});

// Resolves a sliceId from an object, supporting nested paths via '/'.
// A flat key (no '/') resolves in a single step, behaving exactly like a
// direct property access for full backwards compatibility. A path like
// 'meta/vin' walks into nested objects.
const resolveSliceId = (
  obj: Json,
  path: string,
): JsonBasicValueType | undefined => {
  const keys = path.split('/');
  let current: any = obj;
  for (const key of keys) {
    if (current == null) return undefined;
    current = current[key];
  }
  return current as JsonBasicValueType | undefined;
};

// Resolves a composite sliceId from multiple field paths, combining the
// resolved values into a single deterministic hash. Hashing (rather than
// e.g. delimiter-joining) avoids collisions between items whose field values
// themselves contain a separator character. If any of the paths does not
// resolve, returns undefined so the caller can fall back like a single
// unresolved _sliceId path would.
const resolveCompositeSliceId = (
  item: Json,
  paths: string[],
): JsonBasicValueType | undefined => {
  const values: Json = {};
  for (const path of paths) {
    const value = resolveSliceId(item, path);
    if (value === undefined || value === null) return undefined;
    values[path] = value as JsonBasicValueType;
  }
  return hsh(values)._hash as JsonBasicValueType;
};

// Falls back to a content hash of the item when no _sliceId path is
// declared, or the declared path(s) do not resolve for this item — this
// gives every item a stable identity even without a natural key. The index
// (an item's position within the array it is being resolved from) is folded
// into that hash so that two items with identical content — but no key to
// tell them apart — still get distinct fallback ids instead of silently
// colliding into a single slice.
const resolveSliceIdWithFallback = (
  item: Json,
  path: string | string[] | undefined,
  index: number,
): JsonBasicValueType => {
  const resolved = path
    ? Array.isArray(path)
      ? resolveCompositeSliceId(item, path)
      : resolveSliceId(item, path)
    : undefined;
  if (resolved !== undefined && resolved !== null) return resolved;
  return hsh({ ...item, __rowIndex: index } as Json)
    ._hash as JsonBasicValueType;
};

// The layer's "add" map is a plain object keyed by slice id, so two rows
// resolving to the same slice id but differing in a given component's
// content would otherwise silently collapse into one — the later row
// overwrites the earlier one with no trace of the dropped data. Warns so a
// non-unique (or wrongly declared) _sliceId surfaces at conversion time
// instead of only showing up later as unexpectedly thin data.
const warnOnSliceIdCollision = (
  chartName: string | undefined,
  componentKey: string,
  id: string,
  previousHash: string,
  hash: string,
  onSliceIdCollision?: OnSliceIdCollision,
): void => {
  if (previousHash === hash) return;
  console.warn(
    `[rljson-converter] sliceId collision in component "${componentKey}"` +
      (chartName ? ` of chart "${chartName}"` : '') +
      `: multiple rows resolve to slice id "${id}" with different content.` +
      ` Only the last row is kept — the rest are silently dropped. Check` +
      ` whether the declared _sliceId is really unique per row.`,
  );
  onSliceIdCollision?.({ chartName, componentKey, sliceId: id });
};

// Resolves a nested object by walking a slash-separated path.
// Mirrors resolveSliceId but returns the intermediate object rather than a
// primitive, so _path values like 'shapes/singleShapes' work the same way
// _sliceId paths do.
const resolvePath = (obj: any, path: string | undefined): any => {
  if (!path) return undefined;
  const keys = path.split('/');
  let current: any = obj;
  for (const key of keys) {
    if (current == null) return undefined;
    current = current[key];
  }
  return current;
};

const resolvePropertySliceId = (
  obj: Json,
  refType: string,
  chart: DecomposeChart,
  destination?: string,
  itemIndex: number = 0,
  subItemOffsets: Map<string, number[]> = new Map(),
) => {
  const typesIndexed: { [key: string]: string | undefined } = {};
  for (const t of chart._types!) {
    /* v8 ignore next -- @preserve */
    if (t._name)
      Object.assign(typesIndexed, {
        [t._name]: {
          path: t._path,
          sliceId: t._sliceId,
        },
      });
  }
  /* v8 ignore next -- @preserve */
  const type = typesIndexed[refType] as any;
  const typePath = type?.path;
  const typeSliceId = type?.sliceId;

  const sliceIdName = destination ?? refType.toLowerCase() + 'SliceId';

  const sliceIds: Array<SliceIdsRef> = [];
  //No sliceIds of this type present
  const resolvedTypePath = resolvePath(obj, typePath);
  if (resolvedTypePath === undefined)
    return { [sliceIdName]: sliceIds as SliceIdsRef[] };

  //Support for both single and multiple references
  const refObjs = Array.isArray(resolvedTypePath)
    ? (resolvedTypePath as Array<Json>)
    : ([resolvedTypePath] as Array<Json>);

  // Base offset of this parent item's own sub-items within the flattened
  // array the referenced sub-type's own sliceIds table was built from — this
  // keeps the fallback index (and therefore the resulting hash) aligned with
  // the id that sub-type actually assigned to the same object.
  const baseOffset = subItemOffsets.get(refType)?.[itemIndex] ?? 0;

  for (let j = 0; j < refObjs.length; j++) {
    sliceIds.push(
      resolveSliceIdWithFallback(
        refObjs[j],
        typeSliceId,
        baseOffset + j,
      ) as SliceIdsRef,
    );
  }

  //Mapping all child objects correctly
  return { [sliceIdName]: sliceIds as SliceIdsRef[] };
};

const resolvePropertyReference = (
  ref: string,
  obj: Json,
  nestedRljson: Rljson,
  chart: DecomposeChart,
  refType?: string,
  destination?: string,
) => {
  const compName = ref.split('@')[0];
  const refName = destination ?? componentsName(compName, refType);

  const subChart = chart._types?.find((t) => t._name === refType);
  const destinationChart = subChart ?? chart;

  /* v8 ignore next -- @preserve */
  if (!destinationChart[compName])
    throw new Error(
      `Could not find component ${compName} in destination chart! Destination Chart: ${
        refType && refType.length ? refType : 'Main Chart'
      }`,
    );

  //Items we want to create references to
  const refItems = resolvePath(
    obj,
    destinationChart._path as string,
  ) as Array<Json>;
  // No items to reference. The empty array still names the column for the
  // table config; createComponent leaves it out of the rows.
  if (!refItems || !Array.isArray(refItems) || refItems.length === 0) {
    return { [refName]: [] };
  }

  //Hence there could be nested components, we need to synthesize a component
  // only consisting of the items we want to reference
  const refItemComp = createComponent(
    refItems,
    compName,
    destinationChart[compName] as string[] | Json,
    refType,
    subChart,
    nestedRljson,
  );

  //Now we collect the references itself out of the synthesized component
  const refs: Array<ComponentRef> = [];
  for (let idx = 0; idx < refItems.length; idx++) {
    refs.push(
      (refItemComp[componentsName(compName, refType)]._data[idx] as any)
        ._hash as ComponentRef,
    );
  }

  return { [refName]: refs as ComponentRef[] };
};

/**
 * True if a component property references the components of a sub-type
 * ("<component>\@<Type>"), as opposed to its slice ids ("sliceId\@<Type>").
 * @param property - The component property of the chart
 */
const isComponentReference = (
  property: string | DecomposeChartComponentPropertyDef,
): boolean => {
  const origin = typeof property === 'object' ? property.origin : property;
  return origin.includes('@') && origin.split('@')[0] !== 'sliceId';
};

/**
 * The value of a component property for one row. A component reference
 * without any referenced item is left out, like a property without a value,
 * instead of being written as an empty array.
 * @param property - The component property of the chart
 * @param value - The value nestedProperty resolved for the row
 */
const rowValue = (
  property: string | DecomposeChartComponentPropertyDef,
  value: Json | null,
): Json | null => {
  if (!value || !isComponentReference(property)) return value;
  const entries = Object.entries(value);
  const isEmpty =
    entries.length === 1 &&
    Array.isArray(entries[0][1]) &&
    entries[0][1].length === 0;
  return isEmpty ? null : value;
};

const synthesizeObjectFromPath = (
  p: string | DecomposeChartComponentPropertyDef,
) => {
  const path: string =
    typeof p === 'object' && 'destination' in p && 'origin' in p ? p.origin : p;
  const type = typeof p === 'object' && 'type' in p ? p.type : 'string';
  const keys = path.split('/');
  const obj: any = {};
  let current = obj;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (i === keys.length - 1) {
      /* v8 ignore next -- @preserve */
      current[key] = type ?? 'string';
    } else {
      current[key] = {};
      current = current[key];
    }
  }
  return obj;
};

// Pass keys array instead of splitting every time
const nestedProperty = (
  obj: any,
  path:
    | string
    | string[]
    | DecomposeChartComponentPropertyDef
    | DecomposeChartComponentPropertyDef[],
  chart?: DecomposeChart,
  nestedRljson?: Rljson,
  destination?: string,
  itemIndex: number = 0,
  subItemOffsets: Map<string, number[]> = new Map(),
  keepFalsy: boolean = false,
) => {
  if (typeof path === 'object' && 'destination' in path && 'origin' in path) {
    const pathParsed = path as DecomposeChartComponentPropertyDef;
    return nestedProperty(
      obj,
      pathParsed.origin,
      chart,
      nestedRljson,
      pathParsed.destination,
      itemIndex,
      subItemOffsets,
      keepFalsy || !!pathParsed.keepFalsy,
    );
  } else {
    const keys = Array.isArray(path)
      ? (path as string[])
      : (path.split('/') as string[]);
    const key = keys[0];
    if (keys.length === 1) {
      if (key.includes('@')) {
        // Reference to another component
        /* v8 ignore next -- @preserve */
        if (!nestedRljson)
          throw new Error(
            'References to nested types are not possible without defining _types in the chart!',
          );

        // Chart must be provided to resolve references
        /* v8 ignore next -- @preserve */
        if (!chart)
          throw new Error('Chart must be provided to resolve references!');

        const refComp = key.split('@')[0];
        const refType = key.split('@')[1];

        if (refComp === 'sliceId') {
          return resolvePropertySliceId(
            obj,
            refType,
            chart,
            destination,
            itemIndex,
            subItemOffsets,
          );
        } else {
          return resolvePropertyReference(
            key,
            obj,
            nestedRljson,
            chart,
            refType,
            destination,
          );
        }
      }
      if (!obj || obj[key] === undefined || obj[key] === null) return null;
      if (!keepFalsy && !obj[key]) return null;

      return { [destination ? destination : key]: obj[key] };
    } else {
      return nestedProperty(
        obj[key],
        keys.slice(1),
        chart,
        nestedRljson,
        destination,
        itemIndex,
        subItemOffsets,
        keepFalsy,
      );
    }
  }
};

const createComponent = (
  data: Array<Json>,
  componentKey: string,
  componentProperties: string[] | Json,
  typeName?: string,
  chart?: DecomposeChart,
  nestedRljson?: Rljson,
  subItemOffsets: Map<string, number[]> = new Map(),
  onProgress?: OnConvertProgress,
) => {
  if (Array.isArray(componentProperties)) {
    //Array of properties --> loop through properties and collect them as
    // key-value pairs in one object

    const name = componentsName(componentKey, typeName);
    // Reporting on every single item would make onProgress itself the
    // bottleneck for very large arrays, so it's throttled to roughly 100
    // calls per component.
    const progressInterval = Math.max(1, Math.floor(data.length / 100));

    const compArr = new Array(data.length);
    for (let idx = 0; idx < data.length; idx++) {
      const item = data[idx];
      const obj: any = {};
      for (const componentProperty of componentProperties as string[]) {
        Object.assign(
          obj,
          rowValue(
            componentProperty,
            nestedProperty(
              item,
              componentProperty,
              chart,
              nestedRljson,
              undefined,
              idx,
              subItemOffsets,
            ) as Json | null,
          ),
        );
      }
      compArr[idx] = obj;

      if (
        onProgress &&
        (idx % progressInterval === 0 || idx === data.length - 1)
      ) {
        onProgress({ phase: name, processed: idx + 1, total: data.length });
      }
    }
    return {
      [name]: hip(
        { _data: compArr, _type: 'components' },
        { throwOnWrongHashes: false },
      ),
    } as Record<string, ComponentsTable<Json>>;
  } else {
    //Nested object --> loop through keys and create one component per key
    // Then merge them into one component with references to the nested ones
    const nestedComps: Record<string, ComponentsTable<Json>> = {};
    for (const [nestedCompKey, nestedCompProps] of Object.entries(
      componentProperties as Json,
    )) {
      Object.assign(
        nestedComps,
        createComponent(
          data,
          nestedCompKey,
          nestedCompProps as string[] | Json,
          typeName,
          chart,
          nestedRljson,
          subItemOffsets,
          onProgress,
        ),
      );
    }
    const mergedArr = new Array(data.length);
    for (let idx = 0; idx < data.length; idx++) {
      const obj: any = {};
      for (const compKey of Object.keys(componentProperties)) {
        const compName = componentsName(compKey, typeName);
        const comp = nestedComps[compName];
        obj[compName] = comp._data[idx]._hash as ComponentRef;
      }
      mergedArr[idx] = obj;
    }
    const mergedComp: Record<string, ComponentsTable<Json>> = {
      [componentsName(componentKey, typeName)]: hip(
        {
          _data: mergedArr,
          _type: 'components',
        } as ComponentsTable<Json>,
        { throwOnWrongHashes: false },
      ),
    } as any;
    return { ...nestedComps, ...mergedComp };
  }
};

const createComponentTableCfgs = (
  componentKey: string,
  componentProperties: string[] | Json,
  typeName?: string,
  chart?: DecomposeChart,
  nestedRljson?: Rljson,
  data?: Array<Json>,
) => {
  if (Array.isArray(componentProperties)) {
    //Array of properties --> loop through properties and collect them as
    // key-value pairs in one object
    const columns: ColumnCfg[] = [
      { key: '_hash', type: 'string', titleLong: 'Hash', titleShort: 'Hash' },
    ];
    for (const componentProperty of componentProperties as string[]) {
      const skeleton = synthesizeObjectFromPath(componentProperty);
      const propSkeleton = nestedProperty(
        skeleton,
        componentProperty,
        chart,
        nestedRljson,
      );

      // Extract reference info if applicable
      let ref: ColumnCfg['ref'] | undefined;
      let originProperty;

      // Determine destination property name
      if (
        typeof componentProperty === 'object' &&
        'destination' in componentProperty
      ) {
        originProperty = (
          componentProperty as DecomposeChartComponentPropertyDef
        ).origin;
      } else {
        originProperty = componentProperty;
      }

      // Reference to another component
      let refsAsArray = false;
      if (originProperty.includes('@')) {
        const refType = originProperty.split('@')[1];
        const refTypeTable = originProperty.split('@')[0];
        const refTable = componentsName(refTypeTable, refType);

        ref = {
          tableKey: refTable,
          type: refTypeTable == 'sliceId' ? 'sliceIds' : 'components',
        };

        // "@Type" only goes through nestedProperty's reference resolution
        // (resolvePropertySliceId / resolvePropertyReference -- both always
        // resolve to an array of refs, one per matched item at the
        // referenced type's _path) when refType names a Sub-Type actually
        // declared on this chart via _types. The component-encapsulation
        // mechanism above (the nested-object branch of this function) reuses
        // this same "@" column-key convention purely as an internal
        // implementation detail to synthesize its consolidating table, but
        // resolves its refs directly to a single hash in createComponent
        // without ever going through that reference resolution -- so its
        // columns stay scalar `string`.
        refsAsArray = !!chart?._types?.some((t) => t._name === refType);
      }

      // Resolve the actual value from the source data so a directly-addressed
      // array property is typed `jsonArray` instead of the scalar default. The
      // array is still embedded verbatim (not decomposed); only its column
      // type is corrected. References keep their dedicated typing above.
      const sample = ref
        ? null
        : nestedProperty(data![0], componentProperty, chart, nestedRljson);

      // A column the chart gives no type is typed by the first value the
      // items have for it: a number or a boolean keeps its type, everything
      // else stays `string`.
      const hasType =
        typeof componentProperty === 'object' &&
        (componentProperty as DecomposeChartComponentPropertyDef).type !==
          undefined;
      const typeOfValues = (key: string, fallback: unknown) => {
        if (hasType) return fallback;
        for (const item of data!) {
          const value = (
            nestedProperty(item, componentProperty, chart, nestedRljson) as any
          )?.[key];
          if (value === null || value === undefined) continue;
          return typeof value === 'number' || typeof value === 'boolean'
            ? typeof value
            : fallback;
        }
        return fallback;
      };

      // Create column for each key in the propSkeleton
      const column = Object.entries(propSkeleton!).map(
        ([key, value]) =>
          ({
            key,
            type: !!ref
              ? ref.type == 'sliceIds' || refsAsArray
                ? 'jsonArray'
                : 'string'
              : Array.isArray((sample as any)?.[key])
                ? 'jsonArray'
                : typeOfValues(key, value),
            titleLong: key.charAt(0).toUpperCase() + key.slice(1),
            titleShort: key,
            ref,
          }) as ColumnCfg,
      );

      columns.push(...column);
    }
    const tableCfg: TableCfg = {
      key: componentsName(componentKey, typeName),
      type: 'components',
      columns,
      isHead: false,
      isRoot: false,
      isShared: true,
    };
    return [tableCfg];
  } else {
    //Nested object --> loop through keys and create one component per key
    // Then merge them into one component with references to the nested ones
    const nestedCompTableCfgs: TableCfg[] = [];
    for (const [nestedCompKey, nestedCompProps] of Object.entries(
      componentProperties as Json,
    )) {
      const tableCfg = createComponentTableCfgs(
        nestedCompKey,
        nestedCompProps as string[] | Json,
        typeName,
        chart,
        nestedRljson,
        data,
      );
      nestedCompTableCfgs.push(...tableCfg);
    }

    const consolidatingTableCfg: TableCfg[] = createComponentTableCfgs(
      componentKey,
      Object.keys(componentProperties).map((p) =>
        typeName ? `${p}@${typeName}` : `${p}@`,
      ),
      typeName,
      chart![componentKey] as DecomposeChart,
      nestedRljson,
      data,
    );

    return [...nestedCompTableCfgs, ...consolidatingTableCfg];
  }
};

export const fromJson = (
  json: Json | Array<Json>,
  chart: DecomposeChart,
  onProgress?: OnConvertProgress,
  onSliceIdCollision?: OnSliceIdCollision,
): Rljson => {
  //If a single object is passed, convert to array
  if (!Array.isArray(json))
    return fromJson([json], chart, onProgress, onSliceIdCollision);

  //Property Guards
  //............................................................................

  //SubTypes given -> distinguish them by name
  if (!chart._name && Array.isArray(chart._types))
    throw new Error('If subtypes are defined, _name must be provided!');

  //Component names must be unique within one chart
  const componentNames: string[] = [];
  traverse(chart, ({ key }) =>
    isNaN(+key!) &&
    !['origin', 'destination', 'type', 'keepFalsy'].includes(key!) &&
    !key?.startsWith('_')
      ? componentNames.push(key!)
      : null,
  );
  if (new Set(componentNames).size < componentNames.length) {
    const seen = new Set<string>();
    const duplicateNames = new Set<string>();
    for (const name of componentNames) {
      if (seen.has(name)) duplicateNames.add(name);
      seen.add(name);
    }
    throw new Error(
      'All component names must be unique within one chart! Duplicate component names: ' +
        [...duplicateNames].join(', '),
    );
  }

  //Type names must be unique within one chart
  const typeNames: string[] = [];
  traverse(chart, ({ key, value }) =>
    key === '_name' ? typeNames.push(value) : null,
  );
  if (new Set(typeNames).size < typeNames.length)
    throw new Error('All _name properties must be unique within one chart!');

  //SubTypes given --> they need pathes
  if (
    Array.isArray(chart._types) &&
    chart._types.map((t) => t._path).includes(undefined)
  )
    throw new Error('If subtypes are defined, _path must be provided!');

  //.............................................................................
  // Convert nested types first --> references to nested types possible
  const nestedRljson: Rljson = {};
  const nestedInfoMap = new Map<
    string,
    { sliceIdMap: Map<string, string[]>; cakeRef: string }
  >();
  // For every sub-type, the global starting offset (within that sub-type's
  // own flattened, index-aligned item list) of each parent item's sub-items —
  // lets sliceId@Type embedding (further below) recompute the exact same
  // fallback id the sub-type itself assigned to a keyless sub-item.
  const subItemStartOffsets = new Map<string, number[]>();
  if (chart._types && Array.isArray(chart._types)) {
    for (const subType of chart._types as DecomposeChart[]) {
      // Items whose _path does not resolve contribute no sub-items rather
      // than causing an error — a missing nested object simply means there
      // is nothing to convert/reference for that item.
      const subItemsPerItem = json.map((item) => {
        const resolved = resolvePath(item, subType._path as string);
        if (resolved === undefined) return [] as Array<Json>;
        return Array.isArray(resolved) ? resolved : [resolved];
      });

      const nestedJson = subItemsPerItem.flat();

      // A sub-type with no items anywhere across the parent items has
      // nothing to convert or relate — skip it entirely rather than writing
      // an empty shell of tables (sliceIds/components/cake/relation) for it.
      if (nestedJson.length === 0) continue;

      let runningOffset = 0;
      const startOffsets = subItemsPerItem.map((items) => {
        const start = runningOffset;
        runningOffset += items.length;
        return start;
      });
      subItemStartOffsets.set(subType._name as string, startOffsets);

      //Collect sliceIds of nested type for reference resolution
      const nestedSliceIds = new Map<string, string[]>(
        json.map((item, idx) => [
          resolveSliceIdWithFallback(item, chart._sliceId, idx) as string,
          subItemsPerItem[idx].map((subItem: any, j: number) =>
            resolveSliceIdWithFallback(
              subItem,
              subType._sliceId,
              startOffsets[idx] + j,
            ),
          ) as string[],
        ]),
      );

      const nested = fromJson(
        nestedJson,
        subType,
        onProgress,
        onSliceIdCollision,
      );
      /* v8 ignore next -- @preserve */
      const nestedCakeRef = nested[
        (subType._name
          ? subType._name.toLowerCase() + 'Cake'
          : 'cake') as string
      ]._data[0]._hash as string;

      nestedInfoMap.set(subType._name as string, {
        sliceIdMap: nestedSliceIds,
        cakeRef: nestedCakeRef,
      });

      /* v8 ignore else -- @preserve */
      if (nested.tableCfgs) {
        if (!nestedRljson.tableCfgs) {
          nestedRljson.tableCfgs = nested.tableCfgs;
        } else {
          (nestedRljson.tableCfgs as any)._data.push(
            ...(nested.tableCfgs as any)._data,
          );
        }
        delete (nested as any).tableCfgs;
      }

      Object.assign(nestedRljson, nested);
    }
  }

  const ids = json.map((item, idx) =>
    resolveSliceIdWithFallback(item, chart._sliceId, idx),
  );

  // Several items may resolve to the same slice id (e.g. two items sharing
  // one explicitly declared natural key). The "add" list is the set of slice
  // ids added to this table, so it must not contain repeats — even though
  // `ids` itself keeps one entry per source item for the index-aligned
  // lookups below (layers, relations).
  const uniqueIds = [...new Set(ids)];

  const sliceIds: SliceIdsTable = hip(
    {
      _type: 'sliceIds',
      _data: [
        {
          add: uniqueIds as SliceIdsRef[],
        },
      ],
    },
    { throwOnWrongHashes: false },
  );

  //Translating skipped layers if name is given
  const skipLayersForComps = chart._skipLayerCreation
    ? chart._skipLayerCreation.map((l) => componentsName(l, chart._name))
    : [];

  const components: Record<string, ComponentsTable<Json>> = {};
  for (const [layerKey, componentProperties] of Object.entries(chart)) {
    if (!layerKey.startsWith('_')) {
      //Create component
      Object.assign(
        components,
        createComponent(
          json,
          layerKey,
          componentProperties as string[],
          chart._name,
          chart,
          nestedRljson,
          subItemStartOffsets,
          onProgress,
        ),
      );
    }
  }

  const histories: Rljson = {};
  const tableCfgs = [] as Array<TableCfg>;
  const layers: Record<string, LayersTable> = {};

  //Create Histories for Components
  for (const [componentKey] of Object.entries(components)) {
    Object.assign(histories, createInsertHistoryTable(componentKey));
  }

  // Create Layers
  for (const [componentKey, component] of Object.entries(components)) {
    if (skipLayersForComps.includes(componentKey)) continue;

    const layerObj: any = {};
    const hashById = new Map<string, string>();
    for (let idx = 0; idx < component._data.length; idx++) {
      const id = ids[idx] as string;
      const hash = (component._data[idx] as any)._hash as string;
      const previousHash = hashById.get(id);
      if (previousHash !== undefined) {
        warnOnSliceIdCollision(
          chart._name,
          componentKey,
          id,
          previousHash,
          hash,
          onSliceIdCollision,
        );
      }
      hashById.set(id, hash);
      layerObj[id] = hash;
    }
    const layerName = componentKey + 'Layer';
    layers[layerName] = hip(
      {
        _type: 'layers',
        _data: [
          {
            add: layerObj,
            sliceIdsTable: sliceIdsName(chart._name as string),
            sliceIdsTableRow: sliceIds._data[0]._hash as string,
            componentsTable: componentKey,
          } as Layer,
        ],
      },
      { throwOnWrongHashes: false },
    );

    //Create History for Layer
    Object.assign(histories, createInsertHistoryTable(layerName));

    //Create TableCfg for layer
    const layerTableCfg: TableCfg = createLayerTableCfg(layerName);
    tableCfgs.push(layerTableCfg);
    tableCfgs.push(createInsertHistoryTableCfg(layerTableCfg));
  }

  // Create Cake Data
  const typeName = chart._name ?? '';
  const cakeName = chart._name ? chart._name.toLowerCase() + 'Cake' : 'cake';
  const cakeLayers: { [key: string]: LayerRef } = {};
  for (const [layerKey, layer] of Object.entries(layers)) {
    cakeLayers[layerKey] = layer._data[0]._hash as string;
  }

  //Create History for Cake
  Object.assign(histories, createInsertHistoryTable(cakeName));

  // TableCfgs
  for (const [layerKey, componentProperties] of Object.entries(chart)) {
    if (!layerKey.startsWith('_')) {
      const compName = componentsName(layerKey, chart._name);
      //Create TableCfg for component
      const compTableCfgs = createComponentTableCfgs(
        layerKey,
        componentProperties as string[] | Json,
        chart._name as string,
        chart,
        nestedRljson,
        json,
      );

      //Add component TableCfgs and their history TableCfgs
      for (const cfg of compTableCfgs) {
        tableCfgs.push(cfg);
        tableCfgs.push(createInsertHistoryTableCfg(cfg));
      }

      //Create TableCfg for layer
      const layerName = compName + 'Layer';
      const layerTableCfg: TableCfg = createLayerTableCfg(layerName);

      //Add layer TableCfg and its history TableCfg
      tableCfgs.push(layerTableCfg);
      tableCfgs.push(createInsertHistoryTableCfg(layerTableCfg));
    }
  }

  //Create TableCfg for cake
  const cakeTableCfg: TableCfg = createCakeTableCfg(cakeName);

  //Add cake TableCfg and its history TableCfg
  tableCfgs.push(cakeTableCfg);
  tableCfgs.push(createInsertHistoryTableCfg(cakeTableCfg));

  const edits: Rljson = {};

  //Add edits table & tableCfg
  const editsTable: EditsTable = {
    _type: 'edits',
    _data: [],
  };
  Object.assign(edits, {
    [cakeName + 'Edits']: hip(editsTable, { throwOnWrongHashes: false }),
  });
  tableCfgs.push(createEditTableCfg(cakeName));

  //Add multiEdits table & tableCfg
  const multiEditsTable: MultiEditsTable = {
    _type: 'multiEdits',
    _data: [],
  };
  Object.assign(edits, {
    [cakeName + 'MultiEdits']: hip(multiEditsTable, {
      throwOnWrongHashes: false,
    }),
  });
  tableCfgs.push(createMultiEditTableCfg(cakeName));

  //Add edits table & tableCfg
  const editHistoryTable: EditHistoryTable = {
    _type: 'editHistory',
    _data: [],
  };
  Object.assign(edits, {
    [cakeName + 'EditHistory']: hip(editHistoryTable, {
      throwOnWrongHashes: false,
    }),
  });

  tableCfgs.push(createEditHistoryTableCfg(cakeName));

  //Create TableCfg for sliceIds

  //Add sliceIds TableCfg and its history TableCfg
  const sliceIdsTableCfg: TableCfg = createSliceIdsTableCfg(
    chart._name as string,
  );
  tableCfgs.push(sliceIdsTableCfg);
  tableCfgs.push(createInsertHistoryTableCfg(sliceIdsTableCfg));

  //Create History for sliceIds
  Object.assign(
    histories,
    createInsertHistoryTable(sliceIdsName(chart._name as string)),
  );

  // Create Relations for nested types
  const relations: Rljson = {};
  for (const [
    subTypeName,
    { cakeRef, sliceIdMap },
  ] of nestedInfoMap.entries()) {
    const subTypeNamePlural = pluralize(subTypeName);
    const subCakeName = `${subTypeName.toLowerCase()}Cake`;
    const relationName = `${typeName.toLowerCase()}${subTypeNamePlural}`;

    //Create relation TableCfg
    const relationTableCfg: TableCfg = {
      key: relationName,
      type: 'components',
      columns: [
        {
          key: '_hash',
          type: 'string',
          titleLong: 'Hash',
          titleShort: 'Hash',
        },
        {
          key: `${pluralize(subTypeName.toLowerCase())}`,
          type: 'jsonArray',
          titleLong: `${subTypeName} References`,
          titleShort: subTypeNamePlural,
          ref: {
            tableKey: subCakeName,
            type: 'cakes',
          },
        },
      ],
      isHead: false,
      isRoot: false,
      isShared: true,
    };

    //Create relation components
    const relationComponents = Array.from(sliceIdMap.values()).map(
      (subSliceIds) =>
        hip<Json>({
          [`${pluralize(subTypeName.toLowerCase())}`]: [
            {
              ref: cakeRef,
              sliceIds: subSliceIds,
            },
          ],
        }),
    );
    const relationComponentsTable: ComponentsTable<Json> = {
      _type: 'components',
      _data: relationComponents,
    };
    Object.assign(relations, {
      [relationName]: hip(relationComponentsTable, {
        throwOnWrongHashes: false,
      }),
    });

    //Create relation layer
    const relationLayer: Record<string, string> = {};
    let relationLayerIdx = 0;
    for (const sliceId of sliceIdMap.keys()) {
      relationLayer[sliceId] = relationComponents[relationLayerIdx]
        ._hash as string;
      relationLayerIdx++;
    }

    const relationLayerTable: LayersTable = hip<LayersTable>({
      _type: 'layers',
      _data: [
        {
          add: relationLayer,
          sliceIdsTable: sliceIdsName(chart._name as string),
          sliceIdsTableRow: sliceIds._data[0]._hash as string,
          componentsTable: relationName,
        } as Layer,
      ],
    });

    Object.assign(relations, {
      [relationName + 'Layer']: hip(relationLayerTable, {
        throwOnWrongHashes: false,
      }),
    });

    Object.assign(cakeLayers, {
      [relationName + 'Layer']: relationLayerTable._data[0]._hash as string,
    });

    const relationLayerTableCfg = createLayerTableCfg(relationName + 'Layer');

    //Add relation TableCfg and its history TableCfg
    tableCfgs.push(relationTableCfg);
    tableCfgs.push(createInsertHistoryTableCfg(relationTableCfg));
    Object.assign(histories, createInsertHistoryTable(relationName));

    //Add relation layer TableCfg and its history TableCfg
    tableCfgs.push(relationLayerTableCfg);
    tableCfgs.push(createInsertHistoryTableCfg(relationLayerTableCfg));
    Object.assign(histories, createInsertHistoryTable(relationName + 'Layer'));
  }

  //Create Cake
  const cake: Cake = hip<Cake>({
    sliceIdsTable: sliceIdsName(chart._name as string),
    sliceIdsRow: sliceIds._data[0]._hash as string,
    layers: cakeLayers,
  });

  const cakesTable: CakesTable = {
    _type: 'cakes',
    _data: [cake],
  };

  //Merge tableCfgs of nested rljson if existing
  if (nestedRljson.tableCfgs) {
    tableCfgs.push(...nestedRljson.tableCfgs._data);
  }

  //Remove tableCfgs from nested rljson to avoid duplication
  delete nestedRljson.tableCfgs;

  //Assemble tableCfgs table
  const tableCfgsTable: TablesCfgTable = {
    _type: 'tableCfgs',
    _data: tableCfgs.map((cfg) => hip(cfg, { throwOnWrongHashes: false })),
  };

  //Assemble final rljson
  const rljson: Rljson = {
    [sliceIdsName(chart._name as string)]: sliceIds,
    ...components,
    ...layers,
    ...histories,
    ...edits,
    ...relations,
    [cakeName]: cakesTable,
    ...nestedRljson,
    tableCfgs: tableCfgsTable,
  };

  //Assign tableCfgs to rljson tables
  for (const [key, value] of Object.entries(rljson)) {
    if (key === 'tableCfgs' || key.startsWith('_')) continue;

    const tableCfg = tableCfgs.find((cfg) => cfg.key === key);
    /* v8 ignore next -- @preserve */
    if (!tableCfg) throw new Error(`Could not find TableCfg for table ${key}!`);

    (value as any).tableCfg = tableCfg._hash;
  }

  //Remove duplicate entries on all levels
  return removeDuplicates(rljson);
};

// Runs the same conversion fromJson() does — including recursively
// converted _types — but instead of building the full Rljson result,
// collects every SliceIdCollision it detects along the way and groups them
// into one SliceIdCollisionSummary per affected component. The caller is
// explicitly asking for this structured report, so the console.warn
// fromJson() would otherwise print for every colliding row is suppressed
// for the duration of this call.
export const findSliceIdCollisions = (
  json: Json | Array<Json>,
  chart: DecomposeChart,
): SliceIdCollisionSummary[] => {
  const summaryByKey = new Map<string, SliceIdCollisionSummary>();
  const originalWarn = console.warn;

  try {
    console.warn = () => {};
    fromJson(json, chart, undefined, ({ chartName, componentKey, sliceId }) => {
      const key = `${chartName ?? ''} ${componentKey}`;
      let summary = summaryByKey.get(key);
      if (!summary) {
        summary = { chartName, componentKey, collidingSliceIds: [] };
        summaryByKey.set(key, summary);
      }
      if (!summary.collidingSliceIds.includes(sliceId)) {
        summary.collidingSliceIds.push(sliceId);
      }
    });
  } finally {
    console.warn = originalWarn;
  }

  return [...summaryByKey.values()];
};

export const exampleFromJsonJson: Array<Json> = [
  {
    VIN: 'VIN1',
    brand: 'Volkswagen',
    type: 'Polo',
    doors: 5,
    engine: 'Diesel',
    gears: 6,
    transmission: 'Manual',
    colors: {
      sides: 'green',
      roof: 'white',
      highlights: 'chrome',
    },
    wheels: [
      {
        SN: 'BOB37382',
        brand: 'Borbet',
        dimension: '185/60 R16',
      },
    ],
  },
  {
    VIN: 'VIN2',
    brand: 'Volkswagen',
    type: 'Golf',
    doors: 3,
    engine: 'Petrol',
    gears: 7,
    transmission: 'Automatic',
    colors: {
      sides: 'blue',
      roof: 'black',
      highlights: 'chrome',
    },
    wheels: [
      {
        SN: 'BOB37383',
        brand: 'Borbet',
        dimension: '195/55 R16',
      },
    ],
  },
];

export const exampleFromJsonDecomposeSheet: DecomposeChart = {
  _sliceId: 'VIN',
  _name: 'Car',
  general: ['brand', 'type', 'doors'],
  technical: ['engine', 'transmission', 'gears'],
  color: ['colors/sides', 'colors/roof', 'colors/highlights'],
  wheel: ['wheelSliceId', 'wheelBrandRef', 'wheelDimensionRef'],
  _types: [
    {
      _path: 'wheels',
      _sliceId: 'SN',
      _name: 'Wheel',
      brand: ['brand'],
      dimension: ['dimension'],
    },
  ],
};
