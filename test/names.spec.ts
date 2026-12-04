// @license
// Copyright (c) 2025 Rljson
//
// Use of this source code is governed by terms that can be
// found in the LICENSE file in the root of this package.

import { describe, expect, it } from 'vitest';

import { componentsName, pluralize, sliceIdsName } from '../src/names';

describe('names', () => {
  it('names the sliceIds table of a type', () => {
    expect(sliceIdsName('Car')).toBe('carSliceId');
    expect(sliceIdsName('')).toBe('sliceId');
  });

  it('pluralizes a name once', () => {
    expect(pluralize('wheel')).toBe('wheels');
    expect(pluralize('blockParts')).toBe('blockParts');
    expect(pluralize('legacy')).toBe('legacies');
    expect(pluralize('key')).toBe('keys');
  });

  it('names the components table of a component', () => {
    expect(componentsName('general', 'Car')).toBe('carGeneral');
    expect(componentsName('General')).toBe('general');
  });
});
