// @license
// Copyright (c) 2025 Rljson
//
// Use of this source code is governed by terms that can be
// found in the LICENSE file in the root of this package.

import { describe, expect, it } from 'vitest';

import {
  DecomposeChart,
  exampleFromJsonDecomposeSheet,
  exampleFromJsonJson,
  fromJson,
} from '../src/converter';
import { toJson } from '../src/to-json';

describe('toJson', () => {
  it('gives back the JSON of the example', () => {
    const rljson = fromJson(exampleFromJsonJson, exampleFromJsonDecomposeSheet);
    expect(toJson(rljson, exampleFromJsonDecomposeSheet)).toStrictEqual(
      exampleFromJsonJson,
    );
  });

  it('gives back a single object as a list of one', () => {
    const json = { id: 'car1', model: 'X', maker: { name: 'Tesla' } };
    const chart: DecomposeChart = {
      _sliceId: 'id',
      model: ['model', 'maker/name'],
    };
    expect(toJson(fromJson(json, chart), chart)).toStrictEqual([json]);
  });

  it('works without a type name and without a slice id', () => {
    const json = [{ model: 'X' }, { model: 'Y' }];
    const chart: DecomposeChart = { model: ['model'] };
    expect(toJson(fromJson(json, chart), chart)).toStrictEqual(json);
  });

  it('leaves out what fromJson leaves out and what the chart does not name', () => {
    const json = { id: 'car1', model: 'X', doors: 0, color: 'red', unnamed: 1 };
    const chart: DecomposeChart = {
      _sliceId: 'id',
      model: ['model', 'doors', 'color'],
    };
    expect(toJson(fromJson(json, chart), chart)).toStrictEqual([
      { id: 'car1', model: 'X', color: 'red' },
    ]);
  });

  it('gives back falsy values that keepFalsy keeps', () => {
    const json = { id: 'car1', doors: 0 };
    const chart: DecomposeChart = {
      _sliceId: 'id',
      model: [{ origin: 'doors', destination: 'doors', keepFalsy: true }],
    };
    expect(toJson(fromJson(json, chart), chart)).toStrictEqual([json]);
  });

  it('reads a renamed property from its destination', () => {
    const json = { id: 'car1', maker: { name: 'Tesla' } };
    const chart: DecomposeChart = {
      _sliceId: 'id',
      brand: [{ origin: 'maker/name', destination: 'brandName' }],
    };
    const rljson = fromJson(json, chart);
    expect((rljson.brand as any)._data[0].brandName).toBe('Tesla');
    expect(toJson(rljson, chart)).toStrictEqual([json]);
  });

  it('removes the hashes from values that hold objects', () => {
    const json = {
      id: 'car1',
      options: [{ name: 'a', tags: ['x'] }, 'plain', null],
    };
    const chart: DecomposeChart = { _sliceId: 'id', extras: ['options'] };
    // fromJson adds hashes to the objects it reads, so it gets a copy
    const rljson = fromJson(structuredClone(json), chart);
    expect(JSON.stringify((rljson.extras as any)._data)).toContain('_hash');
    expect(toJson(rljson, chart)).toStrictEqual([json]);
  });

  it('keeps a slice id that is a property of the item', () => {
    const json = { id: 'car1', model: 'X' };
    const chart: DecomposeChart = { _sliceId: 'id', model: ['id', 'model'] };
    expect(toJson(fromJson(json, chart), chart)).toStrictEqual([json]);
  });

  it('does not write a slice id made of several properties', () => {
    const json = { a: 'x', b: 'y', model: 'X' };
    const chart: DecomposeChart = { _sliceId: ['a', 'b'], model: ['model'] };
    expect(toJson(fromJson(json, chart), chart)).toStrictEqual([
      { model: 'X' },
    ]);
  });

  it('rebuilds nested components', () => {
    const json = { id: 'car1', dimension: { length: 5036, width: 1999 } };
    const chart: DecomposeChart = {
      _sliceId: 'id',
      dimension: {
        length: ['dimension/length'],
        width: ['dimension/width'],
      },
    };
    expect(toJson(fromJson(json, chart), chart)).toStrictEqual([json]);
  });

  it('reaches components without a layer through the component that holds them', () => {
    const json = { id: 'car1', model: 'X', dimension: { length: 5036 } };
    const chart: DecomposeChart = {
      _sliceId: 'id',
      _skipLayerCreation: ['length', 'model'],
      model: ['model'],
      dimension: { length: ['dimension/length'] },
    };
    // The nested component is reached through its parent; a top level
    // component without a layer cannot be reached
    expect(toJson(fromJson(json, chart), chart)).toStrictEqual([
      { id: 'car1', dimension: { length: 5036 } },
    ]);
  });

  it('leaves out a component without a layer when the component that holds it is missing', () => {
    const json = { id: 'car1', dimension: { length: 5036 } };
    const chart: DecomposeChart = {
      _sliceId: 'id',
      _skipLayerCreation: ['length'],
      dimension: { length: ['dimension/length'] },
    };
    const rljson: any = fromJson(json, chart);
    rljson.dimensionLayer._data[0].add = {};
    expect(toJson(rljson, chart)).toStrictEqual([{ id: 'car1' }]);
  });

  describe('sub-types', () => {
    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      general: ['model'],
      _types: [
        {
          _name: 'Wheel',
          _path: 'wheels',
          _sliceId: 'sn',
          brand: ['brand'],
          _types: [
            {
              _name: 'Bolt',
              _path: 'bolts',
              _sliceId: 'no',
              size: ['size'],
            },
          ],
        },
        {
          _name: 'Engine',
          _path: 'engine',
          _sliceId: 'code',
          _single: true,
          fuel: ['fuel'],
        },
        {
          _name: 'Gadget',
          _path: 'gadgets',
          _sliceId: 'code',
          kind: ['kind'],
        },
      ],
    };

    it('rebuilds lists, single objects and deeper levels', () => {
      const json = [
        {
          id: 'car1',
          model: 'X',
          wheels: [
            {
              sn: 'w1',
              brand: 'A',
              bolts: [
                { no: 'b1', size: 10 },
                { no: 'b2', size: 12 },
              ],
            },
            { sn: 'w2', brand: 'B' },
          ],
          engine: { code: 'e1', fuel: 'diesel' },
        },
        { id: 'car2', model: 'Y', engine: { code: 'e2', fuel: 'petrol' } },
        { id: 'car3', model: 'Z' },
      ];
      expect(toJson(fromJson(json, chart), chart)).toStrictEqual(json);
    });

    it('skips a sub-type without items', () => {
      const json = [{ id: 'car1', model: 'X' }];
      const rljson = fromJson(json, chart);
      expect(rljson.wheelCake).toBeUndefined();
      expect(toJson(rljson, chart)).toStrictEqual(json);
    });

    it('skips parents whose relation holds no children', () => {
      const json = [
        { id: 'car1', model: 'X', wheels: [{ sn: 'w1', brand: 'A' }] },
        { id: 'car2', model: 'Y' },
      ];
      expect(toJson(fromJson(json, chart), chart)).toStrictEqual(json);
    });

    it('skips a parent that has no relation row', () => {
      const json = [
        { id: 'car1', model: 'X', wheels: [{ sn: 'w1', brand: 'A' }] },
      ];
      const rljson: any = fromJson(json, chart);
      rljson.carWheelsLayer._data[0].add = {};
      expect(toJson(rljson, chart)).toStrictEqual([{ id: 'car1', model: 'X' }]);
    });

    it('does not write the references to sub-types as properties', () => {
      const refChart: DecomposeChart = {
        _sliceId: 'id',
        _name: 'Car',
        general: ['model', 'sliceId@Wheel', 'brand@Wheel'],
        _types: [
          { _name: 'Wheel', _path: 'wheels', _sliceId: 'sn', brand: ['brand'] },
        ],
      };
      const json = [
        { id: 'car1', model: 'X', wheels: [{ sn: 'w1', brand: 'A' }] },
      ];
      expect(toJson(fromJson(json, refChart), refChart)).toStrictEqual(json);
    });
  });

  describe('broken input', () => {
    const chart: DecomposeChart = { _sliceId: 'id', model: ['model'] };
    const json = [{ id: 'car1', model: 'X' }];

    it('throws if the cake is missing', () => {
      expect(() => toJson({} as any, chart)).toThrow(
        'The cake table "cake" has no cake.',
      );
    });

    it('gives no items if the slice ids are missing', () => {
      const rljson: any = fromJson(json, chart);
      rljson.cake._data[0].sliceIdsRow = 'unknown';
      expect(toJson(rljson, chart)).toStrictEqual([]);
    });

    it('leaves out the properties of components that are missing', () => {
      const rljson: any = fromJson(json, chart);
      delete rljson.model;
      expect(toJson(rljson, chart)).toStrictEqual([{ id: 'car1' }]);
    });

    it('leaves out an item the layer does not hold', () => {
      const rljson: any = fromJson(json, chart);
      rljson.modelLayer._data[0].add = {};
      expect(toJson(rljson, chart)).toStrictEqual([{ id: 'car1' }]);
    });

    it('leaves out a component whose layer row is missing', () => {
      const rljson: any = fromJson(json, chart);
      rljson.cake._data[0].layers.modelLayer = 'unknown';
      expect(toJson(rljson, chart)).toStrictEqual([{ id: 'car1' }]);
    });

    it('leaves out a component whose layer is missing', () => {
      const rljson: any = fromJson(json, chart);
      delete rljson.cake._data[0].layers.modelLayer;
      expect(toJson(rljson, chart)).toStrictEqual([{ id: 'car1' }]);
    });
  });
});
