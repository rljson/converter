// @license
// Copyright (c) 2025 Rljson
//
// Use of this source code is governed by terms that can be
// found in the LICENSE file in the root of this package.

/**
 * The key of the sliceIds table of a type.
 * @param type - The name of the type, empty for the root type
 */
export const sliceIdsName = (type: string): string =>
  type ? type.toLowerCase() + 'SliceId' : 'sliceId';

/**
 * Pluralizes the name of a type. Leaves already-plural names alone so
 * repeated conversion does not create names like 'blockPartses' from an
 * input already shaped as 'blockParts'. A consonant followed by 'y' takes
 * '-ies' (legacy gives legacies), a vowel followed by 'y' keeps a plain
 * '-s' (key gives keys).
 * @param name - The name
 */
export const pluralize = (name: string): string => {
  if (name.endsWith('s')) return name;
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
  return `${name}s`;
};

/**
 * The key of the components table of a component of a type.
 * @param layerName - The name of the component in the chart
 * @param objName - The name of the type, missing for the root type
 */
export const componentsName = (layerName: string, objName?: string): string =>
  objName
    ? `${objName.toLowerCase()}${
        layerName.charAt(0).toUpperCase() + layerName.slice(1)
      }`
    : layerName.toLowerCase();
