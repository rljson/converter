// @license
// Copyright (c) 2025 Rljson
//
// Use of this source code is governed by terms that can be
// found in the LICENSE file in the root of this package.

import { hsh } from '@rljson/hash';
import { Json } from '@rljson/json';
import { BaseValidator, removeDuplicates, Validate } from '@rljson/rljson';

import { describe, expect, it, vi } from 'vitest';

import {
  ConvertProgress,
  DecomposeChart,
  DecomposeChartComponentPropertyDef,
  exampleFromJsonDecomposeSheet,
  exampleFromJsonJson,
  findSliceIdCollisions,
  fromJson,
} from '../src/converter';

import { expectGolden } from './setup/goldens';

describe('From JSON', () => {
  it('Basic object should convert without Error.', async () => {
    const json = {
      id: 'car1',
      model: 'X',
      manufacturer: 'Tesla',
    };

    const chart: DecomposeChart = {
      _sliceId: 'id',
      model: ['model'],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    await expectGolden('example/converter/simple-object.json').toBe(rljson);
    expect(result).toStrictEqual({});
  });
  it('Basic objects List should convert without Error.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
      },
      {
        id: 'car2',
        model: 'Y',
        manufacturer: 'Tesla',
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      model: ['model'],
      manufacturer: ['manufacturer'],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    await expectGolden('example/converter/simple-list.json').toBe(rljson);
    expect(result).toStrictEqual({});
  });
  it('Basic objects List w/ typed Components should convert w/o errors.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        length: 5036,
        width: 1999,
        height: 1684,
      },
      {
        id: 'car2',
        model: 'Y',
        manufacturer: 'Tesla',
        length: 4751,
        width: 1921,
        height: 1624,
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      model: ['model'],
      manufacturer: ['manufacturer'],
      dimensions: [
        {
          origin: 'length',
          destination: 'length',
          type: 'number',
        } as DecomposeChartComponentPropertyDef,
        {
          origin: 'width',
          destination: 'width',
          type: 'number',
        } as DecomposeChartComponentPropertyDef,
        {
          origin: 'height',
          destination: 'height',
          type: 'number',
        } as DecomposeChartComponentPropertyDef,
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    await expectGolden(
      'example/converter/simple-list-typed-components.json',
    ).toBe(rljson);
    expect(result).toStrictEqual({});
  });
  it('does not double-pluralize names that are already plural', () => {
    const json = {
      id: 'article1',
      blockParts: [
        { id: 'bp1', label: 'left' },
        { id: 'bp2', label: 'right' },
      ],
    };

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Article',
      _types: [
        {
          _sliceId: 'id',
          _path: 'blockParts',
          _name: 'blockParts',
          label: ['label'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    expect(Object.keys(rljson)).toContain('articleblockParts');
    expect(Object.keys(rljson)).not.toContain('articleblockPartses');
  });

  it('pluralizes a consonant followed by "y" with "-ies" and a vowel followed by "y" with "-s"', () => {
    const json = {
      id: 'article1',
      legacy: [{ id: 'l1', era: 'old' }],
      key: [{ id: 'k1', code: 'main' }],
    };

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Article',
      _types: [
        { _sliceId: 'id', _path: 'legacy', _name: 'Legacy', era: ['era'] },
        { _sliceId: 'id', _path: 'key', _name: 'Key', code: ['code'] },
      ],
    };

    const rljson = fromJson(json, chart);
    const keys = Object.keys(rljson);

    expect(keys).toContain('articleLegacies');
    expect(keys).not.toContain('articleLegacys');
    expect(keys).toContain('articleKeys');
    expect(keys).not.toContain('articleKeies');
  });

  it('by default drops falsy property values (0, false, empty string), same as an absent property.', () => {
    const json = {
      id: 'car1',
      mileage: 0,
      electric: false,
      trim: '',
      model: 'X',
    };

    const chart: DecomposeChart = {
      _sliceId: 'id',
      mileage: ['mileage'],
      electric: ['electric'],
      trim: ['trim'],
      model: ['model'],
    };

    const rljson = fromJson(json, chart);

    expect(rljson.mileage._data[0]).not.toHaveProperty('mileage');
    expect(rljson.electric._data[0]).not.toHaveProperty('electric');
    expect(rljson.trim._data[0]).not.toHaveProperty('trim');
  });

  it('keeps a falsy property value (0, false, empty string) when its column def sets keepFalsy.', () => {
    const json = {
      id: 'car1',
      mileage: 0,
      electric: false,
      trim: '',
      model: 'X',
    };

    const chart: DecomposeChart = {
      _sliceId: 'id',
      mileage: [
        {
          origin: 'mileage',
          destination: 'mileage',
          type: 'number',
          keepFalsy: true,
        } as DecomposeChartComponentPropertyDef,
      ],
      electric: [
        {
          origin: 'electric',
          destination: 'electric',
          type: 'boolean',
          keepFalsy: true,
        } as DecomposeChartComponentPropertyDef,
      ],
      trim: [
        {
          origin: 'trim',
          destination: 'trim',
          keepFalsy: true,
        } as DecomposeChartComponentPropertyDef,
      ],
      model: ['model'],
    };

    const rljson = fromJson(json, chart);

    expect(rljson.mileage._data[0]).toMatchObject({ mileage: 0 });
    expect(rljson.electric._data[0]).toMatchObject({ electric: false });
    expect(rljson.trim._data[0]).toMatchObject({ trim: '' });
  });

  it('still treats a genuinely absent property (undefined/null) as absent, even with keepFalsy.', () => {
    const json = {
      id: 'car1',
      nickname: null,
      model: 'X',
    };

    const chart: DecomposeChart = {
      _sliceId: 'id',
      nickname: [
        {
          origin: 'nickname',
          destination: 'nickname',
          keepFalsy: true,
        } as DecomposeChartComponentPropertyDef,
      ],
      unset: [
        {
          origin: 'doesNotExist',
          destination: 'unset',
          keepFalsy: true,
        } as DecomposeChartComponentPropertyDef,
      ],
      model: ['model'],
    };

    const rljson = fromJson(json, chart);

    expect(rljson.nickname._data[0]).not.toHaveProperty('nickname');
    expect(rljson.unset._data[0]).not.toHaveProperty('unset');
  });

  it('List w/ types but w/o names should throw Error.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL9000',
          name: 'Black',
        },
      },
      {
        id: 'car2',
        model: 'Y',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL7000',
          name: 'Gray',
        },
      },
    ];

    expect(() =>
      fromJson(json, {
        _sliceId: 'id',
        model: ['model'],
        manufacturer: ['manufacturer'],
        _types: [
          {
            _path: 'color',
            _sliceId: 'id',
          },
        ],
      }),
    ).toThrow('If subtypes are defined, _name must be provided!');
  });

  it('List w/ types but duplicate type names should throw Error.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL9000',
          name: 'Black',
        },
      },
      {
        id: 'car2',
        model: 'Y',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL7000',
          name: 'Gray',
        },
      },
    ];

    expect(() =>
      fromJson(json, {
        _sliceId: 'id',
        _name: 'Car',
        model: ['model'],
        manufacturer: ['manufacturer'],
        _types: [
          {
            _sliceId: 'id',
            _name: 'Car',
            _path: 'color',
          },
        ],
      }),
    ).toThrow('All _name properties must be unique within one chart!');
  });
  it('List w/ types but duplicate comp names should throw Error.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL9000',
          name: 'Black',
        },
      },
      {
        id: 'car2',
        model: 'Y',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL7000',
          name: 'Gray',
        },
      },
    ];

    expect(() =>
      fromJson(json, {
        _sliceId: 'id',
        _name: 'Car',
        model: ['model'],
        manufacturer: ['manufacturer'],
        _types: [
          {
            _sliceId: 'id',
            _name: 'Color',
            _path: 'color',
            model: ['name'],
          },
        ],
      }),
    ).toThrow(
      'All component names must be unique within one chart! ' +
        'Duplicate component names: model',
    );
  });
  it('List w/ types but multiple duplicate comp names should name each duplicate once.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL9000',
          name: 'Black',
          manufacturer: 'ColorCorp',
        },
      },
    ];

    expect(() =>
      fromJson(json, {
        _sliceId: 'id',
        _name: 'Car',
        model: ['model'],
        manufacturer: ['manufacturer'],
        _types: [
          {
            _sliceId: 'id',
            _name: 'Color',
            _path: 'color',
            model: ['name'],
            manufacturer: ['manufacturer'],
          },
        ],
      }),
    ).toThrow(
      'All component names must be unique within one chart! ' +
        'Duplicate component names: model, manufacturer',
    );
  });
  it('List w/ types but w/o paths should throw Error.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL9000',
          name: 'Black',
        },
      },
      {
        id: 'car2',
        model: 'Y',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL7000',
          name: 'Gray',
        },
      },
    ];
    expect(() =>
      fromJson(json, {
        _sliceId: 'id',
        _name: 'Car',
        model: ['model'],
        manufacturer: ['manufacturer'],
        _types: [
          {
            _sliceId: 'id',
            _name: 'Color',
          },
        ],
      }),
    ).toThrow('If subtypes are defined, _path must be provided!');
  });
  it('List w/ types should convert w/o errors.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL9000',
          name: 'Black',
        },
      },
      {
        id: 'car2',
        model: 'Y',
        manufacturer: 'Tesla',
        color: {
          id: 'RAL7000',
          name: 'Gray',
        },
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      model: ['model'],
      manufacturer: ['manufacturer'],
      _types: [
        {
          _name: 'Color',
          _path: 'color',
          _sliceId: 'id',
          genereral: ['name'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    await expectGolden('example/converter/list-with-types.json').toBe(rljson);
    expect(result).toStrictEqual({});
  });
  it('List w/ types and multilateral references should convert w/o errors.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        screws: [
          {
            id: 'SCW-001',
            type: 'DIN7984',
            material: 'Stainless Steel',
            dimension: 'M4x20',
          },
          {
            id: 'SCW-001',
            type: 'DIN7984',
            material: 'Stainless Steel',
            dimension: 'M4x20',
          },
          {
            id: 'SCW-002',
            type: 'DIN7990',
            material: 'Steel Zinc plated',
            dimension: 'M6x30',
          },
        ],
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      meta: ['model', 'manufacturer'],
      screwRefs: ['sliceId@Screw', 'technical@Screw'],
      _types: [
        {
          _name: 'Screw',
          _path: 'screws',
          _sliceId: 'id',
          technical: ['type', 'material', 'dimension'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const valid = await v.run(rljson);

    await expectGolden('example/converter/list-with-types-multi-ref.json').toBe(
      rljson,
    );

    expect(valid).toStrictEqual({});
  });

  it('leaves a "<component>@Type" reference out of a row that has no item of the sub-type.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        screws: [{ id: 'SCW-001', type: 'DIN7984' }],
      },
      { id: 'car2', model: 'Y' },
      { id: 'car3', model: 'Z', screws: [] },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      meta: ['model'],
      screwRefs: [
        'sliceId@Screw',
        { origin: 'technical@Screw', destination: 'screwTechnicalRefs' },
      ],
      _types: [
        {
          _name: 'Screw',
          _path: 'screws',
          _sliceId: 'id',
          technical: ['type'],
        },
      ],
    };

    const rljson = fromJson(json, chart);
    const rows = (rljson as any).carScrewRefs._data;

    // car2 (no screws) and car3 (empty screws) give the same row, stored once
    expect(rows).toHaveLength(2);
    expect(rows[0].screwTechnicalRefs).toHaveLength(1);
    expect(rows[1]).not.toHaveProperty('screwTechnicalRefs');

    // The column itself stays in the table config
    const tableCfg = (rljson as any).tableCfgs._data.find(
      (cfg: any) => cfg.key === 'carScrewRefs',
    );
    expect(tableCfg.columns.map((c: any) => c.key)).toContain(
      'screwTechnicalRefs',
    );

    // Slice id references are not affected
    expect(rows[1].screwSliceId).toEqual([]);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    expect(await v.run(rljson)).toStrictEqual({});
  });

  it('types a "@Type" reference column jsonArray, since it always resolves to an array of refs, never a bare hash.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        dimension: { length: 5036, width: 1999, height: 1684 },
        screws: [
          {
            id: 'SCW-001',
            type: 'DIN7984',
            material: 'Stainless Steel',
            dimension: 'M4x20',
          },
        ],
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      meta: ['model', 'manufacturer'],
      screwRefs: ['sliceId@Screw', 'technical@Screw'],
      dimension: {
        length: ['dimension/length'],
        width: ['dimension/width'],
        height: ['dimension/height'],
      },
      _types: [
        {
          _name: 'Screw',
          _path: 'screws',
          _sliceId: 'id',
          technical: ['type', 'material', 'dimension'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const columnType = (tableKey: string, columnKey: string) => {
      const tableCfg = rljson.tableCfgs._data.find(
        (cfg: any) => cfg.key === tableKey,
      );
      const column = tableCfg.columns.find((c: any) => c.key === columnKey);
      return column.type;
    };

    // A genuine "@Type" reference into a declared Sub-Type -- even one that
    // (as here) only ever matches a single item -- is typed jsonArray,
    // matching the array resolvePropertyReference/resolvePropertySliceId
    // actually produce (see carScrewRefs._data below).
    expect(columnType('carScrewRefs', 'screwSliceId')).toBe('jsonArray');
    expect(columnType('carScrewRefs', 'screwTechnical')).toBe('jsonArray');
    expect((rljson as any).carScrewRefs._data[0].screwTechnical).toBeInstanceOf(
      Array,
    );

    // The unrelated nested-object component-encapsulation mechanism (see
    // "Component Encapsulation" tests below) reuses the same "@" column-key
    // convention purely as an internal implementation detail and resolves
    // its refs to a single hash directly in createComponent, without going
    // through that reference resolution -- so it stays scalar `string`.
    expect(columnType('carDimension', 'carLength')).toBe('string');
    expect(typeof (rljson as any).carDimension._data[0].carLength).toBe(
      'string',
    );
  });

  it('List w/ types and named multilateral references should convert w/o errors.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        screws: [
          {
            id: 'SCW-001',
            type: 'DIN7984',
            material: 'Stainless Steel',
            dimension: 'M4x20',
          },
          {
            id: 'SCW-001',
            type: 'DIN7984',
            material: 'Stainless Steel',
            dimension: 'M4x20',
          },
          {
            id: 'SCW-002',
            type: 'DIN7990',
            material: 'Steel Zinc plated',
            dimension: 'M6x30',
          },
        ],
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      meta: ['model', 'manufacturer'],
      screwRefs: [
        'sliceId@Screw',
        'technical@Screw',
        { origin: 'sliceId@Screw', destination: 'pointToScrewIds' },
        { origin: 'technical@Screw', destination: 'pointToScrewTechnical' },
      ],
      _types: [
        {
          _name: 'Screw',
          _path: 'screws',
          _sliceId: 'id',
          technical: ['type', 'material', 'dimension'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const valid = await v.run(rljson);

    await expectGolden(
      'example/converter/list-with-types-named-multi-ref.json',
    ).toBe(rljson);

    expect(valid).toStrictEqual({});
  });
  it('List w/ types and references should convert w/o errors.', async () => {
    const json = [
      {
        id: 'car1',
        color: {
          id: 'RAL9000',
          name: 'Black',
        },
      },
      {
        id: 'car2',
        color: {
          id: 'RAL7000',
          name: 'Gray',
        },
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      colorRefs: ['sliceId@Color', 'general@Color'],
      _types: [
        {
          _name: 'Color',
          _path: 'color',
          _sliceId: 'id',
          general: ['name'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    await expectGolden('example/converter/list-with-types-and-refs.json').toBe(
      rljson,
    );
    expect(result).toStrictEqual({});
  });
  it('List w/ types, references and an additional flat property should convert w/o errors.', async () => {
    const json = [
      {
        id: 'car1',
        color: {
          id: 'RAL9000',
          name: 'Black',
        },
      },
      {
        id: 'car2',
        color: {
          id: 'RAL7000',
          name: 'Gray',
        },
      },
      {
        id: 'car3',
        color: {
          id: 'RAL9000',
          name: 'Black',
        },
        size: 'large',
      },
      {
        id: 'car4',
        color: {
          id: 'RAL7000',
          name: 'Gray',
        },
        size: 'medium',
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      colorRefs: ['sliceId@Color', 'general@Color'],
      size: ['size'],
      _types: [
        {
          _name: 'Color',
          _path: 'color',
          _sliceId: 'id',
          general: ['name'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    await expectGolden(
      'example/converter/list-with-types-and-refs-and-size.json',
    ).toBe(rljson);
    expect(result).toStrictEqual({});
  });
  it('Object with nested components should convert w/o errors.', async () => {
    const json = {
      id: 'car1',
      model: 'X',
      manufacturer: 'Tesla',
      registration: {
        country: 'D',
        licensePlate: 'B-TX-100',
      },
      dimension: {
        length: 5036,
        width: 1999,
        height: 1684,
      },
    };
    const chart: DecomposeChart = {
      _sliceId: 'id',
      info: ['model', 'manufacturer'],
      registration: ['registration/country', 'registration/licensePlate'],
      dimension: {
        length: ['dimension/length'],
        width: ['dimension/width'],
        height: ['dimension/height'],
      },
      brand: [
        { origin: 'manufacturer', destination: 'brand' },
        { origin: 'model', destination: 'type' },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    expect(Object.keys(rljson)).toEqual([
      'sliceId',
      'info',
      'registration',
      'length',
      'width',
      'height',
      'dimension',
      'brand',
      'infoLayer',
      'registrationLayer',
      'lengthLayer',
      'widthLayer',
      'heightLayer',
      'dimensionLayer',
      'brandLayer',
      'infoInsertHistory',
      'registrationInsertHistory',
      'lengthInsertHistory',
      'widthInsertHistory',
      'heightInsertHistory',
      'dimensionInsertHistory',
      'brandInsertHistory',
      'infoLayerInsertHistory',
      'registrationLayerInsertHistory',
      'lengthLayerInsertHistory',
      'widthLayerInsertHistory',
      'heightLayerInsertHistory',
      'dimensionLayerInsertHistory',
      'brandLayerInsertHistory',
      'cakeInsertHistory',
      'sliceIdInsertHistory',
      'cakeEdits',
      'cakeMultiEdits',
      'cakeEditHistory',
      'cake',
      'tableCfgs',
      '_hash',
    ]);

    await expectGolden('example/converter/component-encapsulation.json').toBe(
      rljson,
    );
    expect(result).toStrictEqual({});
  });

  it('Object with nested components and named type should convert w/o errors.', async () => {
    const json = {
      id: 'car1',
      model: 'X',
      manufacturer: 'Tesla',
      registration: {
        country: 'D',
        licensePlate: 'B-TX-100',
      },
      dimension: {
        length: 5036,
        width: 1999,
        height: 1684,
      },
    };
    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      info: ['model', 'manufacturer'],
      registration: ['registration/country', 'registration/licensePlate'],
      dimension: {
        length: ['dimension/length'],
        width: ['dimension/width'],
        height: ['dimension/height'],
      },
      brand: [
        { origin: 'manufacturer', destination: 'brand' },
        { origin: 'model', destination: 'type' },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    expect(Object.keys(rljson)).toEqual([
      'carSliceId',
      'carInfo',
      'carRegistration',
      'carLength',
      'carWidth',
      'carHeight',
      'carDimension',
      'carBrand',
      'carInfoLayer',
      'carRegistrationLayer',
      'carLengthLayer',
      'carWidthLayer',
      'carHeightLayer',
      'carDimensionLayer',
      'carBrandLayer',
      'carInfoInsertHistory',
      'carRegistrationInsertHistory',
      'carLengthInsertHistory',
      'carWidthInsertHistory',
      'carHeightInsertHistory',
      'carDimensionInsertHistory',
      'carBrandInsertHistory',
      'carInfoLayerInsertHistory',
      'carRegistrationLayerInsertHistory',
      'carLengthLayerInsertHistory',
      'carWidthLayerInsertHistory',
      'carHeightLayerInsertHistory',
      'carDimensionLayerInsertHistory',
      'carBrandLayerInsertHistory',
      'carCakeInsertHistory',
      'carSliceIdInsertHistory',
      'carCakeEdits',
      'carCakeMultiEdits',
      'carCakeEditHistory',
      'carCake',
      'tableCfgs',
      '_hash',
    ]);

    await expectGolden(
      'example/converter/component-encapsulation-with-named-type.json',
    ).toBe(rljson);
    expect(result).toStrictEqual({});
  });

  it('Object with nested components but skipping layers should convert w/o errors.', async () => {
    const json = {
      id: 'car1',
      model: 'X',
      manufacturer: 'Tesla',
      registration: {
        country: 'D',
        licensePlate: 'B-TX-100',
      },
      dimension: {
        length: 5036,
        width: 1999,
        height: 1684,
      },
    };
    const chart: DecomposeChart = {
      _sliceId: 'id',
      _skipLayerCreation: ['length', 'width', 'height'],
      dimension: {
        length: ['dimension/length'],
        width: ['dimension/width'],
        height: ['dimension/height'],
      },
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    expect(Object.keys(rljson)).toEqual([
      'sliceId',
      'length',
      'width',
      'height',
      'dimension',
      'dimensionLayer',
      'lengthInsertHistory',
      'widthInsertHistory',
      'heightInsertHistory',
      'dimensionInsertHistory',
      'dimensionLayerInsertHistory',
      'cakeInsertHistory',
      'sliceIdInsertHistory',
      'cakeEdits',
      'cakeMultiEdits',
      'cakeEditHistory',
      'cake',
      'tableCfgs',
      '_hash',
    ]);

    await expectGolden(
      'example/converter/component-encapsulation-with-skipping.json',
    ).toBe(rljson);
    expect(result).toStrictEqual({});
  });
  it('Named Object with nested components but skipping layers should convert w/o errors.', async () => {
    const json = [
      {
        id: 'car1',
        model: 'X',
        manufacturer: 'Tesla',
        registration: {
          country: 'D',
          licensePlate: 'B-TX-100',
        },
        dimension: {
          length: 5036,
          width: 1999,
          height: 1684,
        },
      },
      {
        id: 'car2',
        model: 'Y',
        manufacturer: 'Tesla',
        registration: {
          country: 'D',
          licensePlate: 'B-TY-200',
        },
        dimension: {
          length: 4751,
          width: 1921,
          height: 1624,
        },
      },
    ];
    const chart: DecomposeChart = {
      _name: 'Car',
      _sliceId: 'id',
      _skipLayerCreation: ['length', 'width', 'height'],
      manufacturer: ['manufacturer'],
      dimension: {
        length: ['dimension/length'],
        width: ['dimension/width'],
        height: ['dimension/height'],
      },
    };

    const rljson = fromJson(json, chart);
    removeDuplicates(rljson);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    expect(Object.keys(rljson)).toEqual([
      'carSliceId',
      'carManufacturer',
      'carLength',
      'carWidth',
      'carHeight',
      'carDimension',
      'carManufacturerLayer',
      'carDimensionLayer',
      'carManufacturerInsertHistory',
      'carLengthInsertHistory',
      'carWidthInsertHistory',
      'carHeightInsertHistory',
      'carDimensionInsertHistory',
      'carManufacturerLayerInsertHistory',
      'carDimensionLayerInsertHistory',
      'carCakeInsertHistory',
      'carSliceIdInsertHistory',
      'carCakeEdits',
      'carCakeMultiEdits',
      'carCakeEditHistory',
      'carCake',
      'tableCfgs',
      '_hash',
    ]);

    await expectGolden(
      'example/converter/component-named-encapsulation-with-skipping.json',
    ).toBe(rljson);
    expect(result).toStrictEqual({});
  });

  it('Example should convert w/o errors.', async () => {
    const json = exampleFromJsonJson;
    const decomposeSheet = exampleFromJsonDecomposeSheet;

    const rljson = fromJson(json, decomposeSheet);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    await expectGolden('example/converter/converter-example.json').toBe(rljson);
    expect(result).toStrictEqual({});
  });

  it('Array-valued properties are embedded as-is and typed jsonArray.', async () => {
    // Arrays addressed directly through a normal-path component are embedded
    // verbatim (NOT decomposed) and their TableCfg column is typed `jsonArray`.
    // Both arrays of primitives (`tags`) and arrays of objects (`wheels`) are
    // supported this way.
    const json = [
      {
        id: 'car1',
        tags: ['fast', 'red'],
        wheels: [
          { SN: 'BOB37382', brand: 'Borbet' },
          { SN: 'BOB37383', brand: 'Michelin' },
        ],
      },
      {
        id: 'car2',
        tags: ['eco'],
        wheels: [{ SN: 'BOB37384', brand: 'Borbet' }],
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      tags: ['tags'],
      wheels: ['wheels'],
    };

    const rljson = fromJson(json, chart);

    // The arrays are embedded unchanged in their components.
    expect((rljson as any).tags._data[0].tags).toEqual(['fast', 'red']);
    expect((rljson as any).wheels._data[0].wheels).toHaveLength(2);

    // Both component columns are typed `jsonArray`.
    const columnType = (table: string) =>
      (rljson as any).tableCfgs._data
        .find((c: any) => c.key === table)
        .columns.find((c: any) => c.key === table).type;
    expect(columnType('tags')).toBe('jsonArray');
    expect(columnType('wheels')).toBe('jsonArray');

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    await expectGolden('example/converter/array-as-is.json').toBe(rljson);
    expect(result).toStrictEqual({});
  });

  it('Basic object with nested sliceId should convert without Error.', async () => {
    const json = {
      meta: { id: 'car1' },
      model: 'X',
      manufacturer: 'Tesla',
    };

    const chart: DecomposeChart = {
      _sliceId: 'meta/id',
      model: ['model'],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    // Backwards compatibility: a nested sliceId must produce byte-identical
    // RLJSON to the flat equivalent that points at the same resolved value.
    const flatRljson = fromJson(
      { id: 'car1', model: 'X', manufacturer: 'Tesla' },
      { _sliceId: 'id', model: ['model'] },
    );

    expect(rljson).toStrictEqual(flatRljson);
    await expectGolden(
      'example/converter/simple-object-nested-slice-id.json',
    ).toBe(rljson);
    expect(result).toStrictEqual({});
  });

  it('Basic objects List with nested sliceId should convert without Error.', async () => {
    const json = [
      {
        meta: { id: 'car1' },
        model: 'X',
        manufacturer: 'Tesla',
      },
      {
        meta: { id: 'car2' },
        model: 'Y',
        manufacturer: 'Tesla',
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'meta/id',
      model: ['model'],
      manufacturer: ['manufacturer'],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    // Backwards compatibility: identical to the flat-sliceId equivalent.
    const flatRljson = fromJson(
      [
        { id: 'car1', model: 'X', manufacturer: 'Tesla' },
        { id: 'car2', model: 'Y', manufacturer: 'Tesla' },
      ],
      { _sliceId: 'id', model: ['model'], manufacturer: ['manufacturer'] },
    );

    expect(rljson).toStrictEqual(flatRljson);
    await expectGolden(
      'example/converter/simple-list-nested-slice-id.json',
    ).toBe(rljson);
    expect(result).toStrictEqual({});
  });

  it('Basic objects List with nested sliceId and unknown string chart entry should convert without Error.', async () => {
    const json = [
      {
        meta: { id: 'car1' },
        model: 'X',
        manufacturer: 'Tesla',
      },
      {
        meta: { id: 'car2' },
        model: 'Y',
        manufacturer: 'Tesla',
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'meta/id',
      model: ['model'],
      manufacturer: ['manufacturer'],
      notthere: ['notthere'],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    expect(result).toStrictEqual({});
  });

  it('Basic objects List with nested sliceId and a missing intermediate object should not throw.', () => {
    const json = [
      {
        meta: { id: 'car1' },
        model: 'X',
      },
      {
        // meta is missing entirely here, so the nested sliceId path
        // 'meta/id' cannot be resolved for this item — it falls back to a
        // content hash of the item itself.
        model: 'Y',
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'meta/id',
      model: ['model'],
    };

    const rljson = fromJson(json, chart);
    const ids = (rljson.sliceId as any)._data[0].add as string[];

    expect(ids[0]).toBe('car1');
    expect(ids[1]).toBe(
      hsh({ ...(json[1] as any), __rowIndex: 1 } as any)._hash,
    );
  });

  it('Basic objects List with no _sliceId declared should derive a distinct id per item from a content-and-position hash.', () => {
    const json = [{ model: 'X' }, { model: 'Y' }, { model: 'X' }];

    const chart: DecomposeChart = {
      model: ['model'],
    };

    const rljson = fromJson(json, chart);
    const ids = (rljson.sliceId as any)._data[0].add as string[];

    expect(ids[0]).toBe((hsh({ model: 'X', __rowIndex: 0 }) as any)._hash);
    expect(ids[1]).toBe((hsh({ model: 'Y', __rowIndex: 1 }) as any)._hash);
    expect(ids[2]).toBe((hsh({ model: 'X', __rowIndex: 2 }) as any)._hash);
    // Item 0 and item 2 share identical content but its position in the
    // array is folded into the fallback hash, so they no longer collide into
    // the same sliceId.
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('List w/ types and no natural key on the sub-type should derive sliceIds from a content-and-position hash.', async () => {
    const json = [
      {
        id: 'car1',
        wheels: [{ brand: 'Borbet' }, { brand: 'Michelin' }],
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      _types: [
        {
          _name: 'Wheel',
          _path: 'wheels',
          general: ['brand'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);
    expect(result).toStrictEqual({});

    const wheelIds = (rljson.wheelSliceId as any)._data[0].add as string[];
    expect(wheelIds).toEqual([
      (hsh({ brand: 'Borbet', __rowIndex: 0 }) as any)._hash,
      (hsh({ brand: 'Michelin', __rowIndex: 1 }) as any)._hash,
    ]);
  });

  it('List w/ types and duplicate-content sub-items with no natural key should still get distinct, addressable slices.', async () => {
    const json = [
      {
        id: 'car1',
        wheels: [{ brand: 'Borbet' }, { brand: 'Borbet' }],
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      _types: [
        {
          _name: 'Wheel',
          _path: 'wheels',
          general: ['brand'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);
    expect(result).toStrictEqual({});

    // Two physically distinct wheels with identical content and no natural
    // key cannot be told apart by content alone — but their position within
    // the array is folded into the fallback sliceId, so they still get two
    // distinct, addressable slices instead of collapsing into one.
    const wheelIds = (rljson.wheelSliceId as any)._data[0].add as string[];
    expect(new Set(wheelIds).size).toBe(2);

    const wheelGeneralLayer = (rljson.wheelGeneralLayer as any)._data[0]
      .add as Record<string, string>;
    expect(
      Object.keys(wheelGeneralLayer).filter((k) => k !== '_hash'),
    ).toHaveLength(2);

    // The underlying "brand: Borbet" content is still genuinely identical,
    // so — independently of sliceId identity — it still collapses to one
    // shared component row; both distinct wheel slices point at it.
    expect((rljson.wheelGeneral as any)._data).toHaveLength(1);
  });

  it('warns when two rows share a declared sliceId but differ in content, since the second silently overwrites the first.', () => {
    const json = [
      { id: 'car1', color: 'red' },
      { id: 'car1', color: 'blue' },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      general: ['color'],
    };

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rljson = fromJson(json, chart);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain('carGeneral');
    expect(warnSpy.mock.calls[0][0]).toContain('Car');

    // Existing behavior is unchanged by the warning: the second row's
    // content still silently wins in the layer.
    const generalLayer = (rljson.carGeneralLayer as any)._data[0].add;
    const carSliceId = (rljson.carSliceId as any)._data[0].add[0];
    const generalHashes = (rljson.carGeneral as any)._data.map(
      (row: any) => row._hash,
    );
    expect(generalLayer[carSliceId]).toBe(generalHashes[1]);

    warnSpy.mockRestore();
  });

  it('warns without naming a chart when the chart declares no _name.', () => {
    const json = [
      { id: 'car1', color: 'red' },
      { id: 'car1', color: 'blue' },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      general: ['color'],
    };

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fromJson(json, chart);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).not.toContain('of chart');

    warnSpy.mockRestore();
  });

  it('does not warn when two rows share a declared sliceId with identical content.', () => {
    const json = [
      { id: 'car1', color: 'red' },
      { id: 'car1', color: 'red' },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      general: ['color'],
    };

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fromJson(json, chart);

    expect(warnSpy).not.toHaveBeenCalled();

    warnSpy.mockRestore();
  });

  it('sliceId@Type reference embedding should use the content-hash fallback for a keyless sub-type.', async () => {
    const json = [
      {
        id: 'car1',
        screws: [
          { material: 'Stainless Steel', dimension: 'M4x20' },
          { material: 'Steel Zinc plated', dimension: 'M6x30' },
        ],
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      screwRefs: ['sliceId@Screw'],
      _types: [
        {
          _name: 'Screw',
          _path: 'screws',
          technical: ['material', 'dimension'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);
    expect(result).toStrictEqual({});

    const embeddedIds = (rljson.carScrewRefs as any)._data[0]
      .screwSliceId as string[];

    expect(embeddedIds).toEqual([
      (
        hsh({
          material: 'Stainless Steel',
          dimension: 'M4x20',
          __rowIndex: 0,
        }) as any
      )._hash,
      (
        hsh({
          material: 'Steel Zinc plated',
          dimension: 'M6x30',
          __rowIndex: 1,
        }) as any
      )._hash,
    ]);
  });

  it('sliceId@Type embedded inside a general@Type-synthesized sub-component should still resolve w/o errors.', async () => {
    // general@Type re-synthesizes the referenced type's own component
    // independently (see resolvePropertyReference), outside of the recursive
    // fromJson call that originally built that type's tables. When the
    // referenced component itself contains a sliceId@Type reference to a
    // further keyless sub-type, that re-synthesis has no way to know the
    // real base offset the original recursive call assigned — it falls back
    // to treating the item as if it were first (offset 0).
    const json = [
      {
        id: 'car1',
        colors: [{ id: 'RAL9000', pigments: [{ name: 'Titanium White' }] }],
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      colorRefs: ['general@Color'],
      _types: [
        {
          _name: 'Color',
          _path: 'colors',
          _sliceId: 'id',
          general: ['sliceId@Pigment'],
          _types: [
            {
              _name: 'Pigment',
              _path: 'pigments',
              info: ['name'],
            },
          ],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);
    expect(result).toStrictEqual({});

    const embeddedRef = (rljson.carColorRefs as any)._data[0]
      .colorGeneral as string[];
    expect(embeddedRef).toHaveLength(1);

    // With a single color and a single pigment, the real base offset and the
    // offset-0 fallback happen to coincide, so the re-synthesized reference
    // still points at an actual row of the real colorGeneral table.
    const colorGeneralHashes = (rljson.colorGeneral as any)._data.map(
      (row: any) => row._hash,
    );
    expect(colorGeneralHashes).toContain(embeddedRef[0]);
  });

  it('Composite _sliceId (array of field paths) should combine resolved values into one deterministic sliceId.', () => {
    const json = [
      { make: 'Volkswagen', model: 'Polo', doors: 5 },
      { make: 'Volkswagen', model: 'Golf', doors: 3 },
    ];

    const chart: DecomposeChart = {
      _sliceId: ['make', 'model'],
      general: ['doors'],
    };

    const rljson = fromJson(json, chart);
    const ids = (rljson.sliceId as any)._data[0].add as string[];

    expect(ids[0]).toBe(
      (hsh({ make: 'Volkswagen', model: 'Polo' }) as any)._hash,
    );
    expect(ids[1]).toBe(
      (hsh({ make: 'Volkswagen', model: 'Golf' }) as any)._hash,
    );
    // Sharing a value in one field but not the other must not collapse the
    // two items into the same sliceId.
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('Composite _sliceId should fall back to a content hash when one of its fields does not resolve for an item.', () => {
    const json = [
      { make: 'Volkswagen', model: 'Polo' },
      // 'model' is missing here, so the composite key ['make', 'model']
      // cannot fully resolve for this item.
      { make: 'Volkswagen' },
    ];

    const chart: DecomposeChart = {
      _sliceId: ['make', 'model'],
      general: ['make'],
    };

    const rljson = fromJson(json, chart);
    const ids = (rljson.sliceId as any)._data[0].add as string[];

    expect(ids[0]).toBe(
      (hsh({ make: 'Volkswagen', model: 'Polo' }) as any)._hash,
    );
    expect(ids[1]).toBe(
      (hsh({ ...(json[1] as any), __rowIndex: 1 }) as any)._hash,
    );
  });

  it('Composite _sliceId should support nested paths for each of its fields.', () => {
    const json = {
      meta: { region: 'EU', id: 'car1' },
      model: 'X',
    };

    const chart: DecomposeChart = {
      _sliceId: ['meta/region', 'meta/id'],
      general: ['model'],
    };

    const rljson = fromJson(json, chart);
    const ids = (rljson.sliceId as any)._data[0].add as string[];

    expect(ids[0]).toBe(
      (hsh({ 'meta/region': 'EU', 'meta/id': 'car1' }) as any)._hash,
    );
  });

  it("Composite _sliceId on a sub-type should combine that sub-type's own field values.", async () => {
    const json = [
      {
        id: 'car1',
        wheels: [
          { axle: 'front', side: 'left', brand: 'Borbet' },
          { axle: 'front', side: 'right', brand: 'Borbet' },
        ],
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      _types: [
        {
          _name: 'Wheel',
          _path: 'wheels',
          _sliceId: ['axle', 'side'],
          general: ['brand'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);
    expect(result).toStrictEqual({});

    const wheelIds = (rljson.wheelSliceId as any)._data[0].add as string[];
    expect(wheelIds).toEqual([
      (hsh({ axle: 'front', side: 'left' }) as any)._hash,
      (hsh({ axle: 'front', side: 'right' }) as any)._hash,
    ]);
  });

  it('sliceId@Type reference embedding should use the composite-key hash when the sub-type declares a composite _sliceId.', async () => {
    const json = [
      {
        id: 'car1',
        screws: [
          { axle: 'front', side: 'left', material: 'Stainless Steel' },
          { axle: 'front', side: 'right', material: 'Steel Zinc plated' },
        ],
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      screwRefs: ['sliceId@Screw'],
      _types: [
        {
          _name: 'Screw',
          _path: 'screws',
          _sliceId: ['axle', 'side'],
          technical: ['material'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);
    expect(result).toStrictEqual({});

    const embeddedIds = (rljson.carScrewRefs as any)._data[0]
      .screwSliceId as string[];

    expect(embeddedIds).toEqual([
      (hsh({ axle: 'front', side: 'left' }) as any)._hash,
      (hsh({ axle: 'front', side: 'right' }) as any)._hash,
    ]);
  });

  it('List w/ types and references with nested sliceIds should convert w/o errors.', async () => {
    const json = [
      {
        meta: { vin: 'car1' },
        color: {
          ref: { id: 'RAL9000' },
          name: 'Black',
        },
      },
      {
        meta: { vin: 'car2' },
        color: {
          ref: { id: 'RAL7000' },
          name: 'Gray',
        },
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'meta/vin',
      _name: 'Car',
      colorRefs: ['sliceId@Color', 'general@Color'],
      _types: [
        {
          _name: 'Color',
          _path: 'color',
          _sliceId: 'ref/id',
          general: ['name'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    // Backwards compatibility: identical to the flat-sliceId equivalent for
    // both the parent type and the referenced sub-type.
    const flatRljson = fromJson(
      [
        { vin: 'car1', color: { id: 'RAL9000', name: 'Black' } },
        { vin: 'car2', color: { id: 'RAL7000', name: 'Gray' } },
      ],
      {
        _sliceId: 'vin',
        _name: 'Car',
        colorRefs: ['sliceId@Color', 'general@Color'],
        _types: [
          {
            _name: 'Color',
            _path: 'color',
            _sliceId: 'id',
            general: ['name'],
          },
        ],
      },
    );

    expect(rljson).toStrictEqual(flatRljson);
    await expectGolden(
      'example/converter/list-with-types-and-refs-nested-slice-id.json',
    ).toBe(rljson);
    expect(result).toStrictEqual({});
  });

  it('List w/ types and references with nested sliceIds and non-existent _path should not throw and skip the missing objects.', async () => {
    const json = [
      {
        meta: { vin: 'car1' },
        color: {
          ref: { id: 'RAL9000' },
          name: 'Black',
        },
        other: {
          ref: { id: 'RAL9000' },
          name: 'Black',
        },
      },
      {
        meta: { vin: 'car2' },
        color: {
          ref: { id: 'RAL7000' },
          name: 'Gray',
        },
        other: {
          ref: { id: 'RAL7000' },
          name: 'Gray',
        },
      },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'meta/vin',
      _name: 'Car',
      colorRefs: ['sliceId@Color', 'general@Color'],
      _types: [
        {
          _name: 'Color',
          _path: 'color/color',
          _sliceId: 'ref/id',
          general: ['name'],
        },
        {
          _name: 'Other',
          _path: 'other',
          _sliceId: 'ref/id',
          g2: ['name'],
        },
      ],
    };

    expect(() => fromJson(json, chart)).not.toThrow();

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);

    // No item has a resolvable 'color/color' path, so the nested Color type
    // has zero items and is omitted from the output entirely — no
    // colorSliceId/colorGeneral/colorCake/carColors tables are written.
    // Explicit reference columns (colorRefs) are unaffected and still
    // resolve to empty arrays instead of erroring.
    await expectGolden(
      'example/converter/list-with-types-and-refs-nested-slice-id-missing-path.json',
    ).toBe(rljson);
    expect(result).toStrictEqual({});

    expect(rljson.colorSliceId).toBeUndefined();
    expect(rljson.colorGeneral).toBeUndefined();
    expect(rljson.colorCake).toBeUndefined();
    expect(rljson.carColors).toBeUndefined();
    expect(rljson.carColorsLayer).toBeUndefined();
    expect(
      (rljson.carCake as any)._data[0].layers.carColorsLayer,
    ).toBeUndefined();

    // Other has a resolvable path for every item, so it is written normally.
    expect(rljson.otherSliceId).toBeDefined();
    expect(
      (rljson.carCake as any)._data[0].layers.carOthersLayer,
    ).toBeDefined();
  });

  it('List w/ types where a type has zero items overall should be omitted entirely.', async () => {
    const json = [
      { id: 'car1', model: 'X' },
      { id: 'car2', model: 'Y' },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      _name: 'Car',
      model: ['model'],
      _types: [
        {
          _name: 'Wheel',
          _path: 'wheels', // no car in this data set has a 'wheels' property
          _sliceId: 'SN',
          general: ['brand'],
        },
      ],
    };

    const rljson = fromJson(json, chart);

    const v = new Validate();
    v.addValidator(new BaseValidator());
    const result = await v.run(rljson);
    expect(result).toStrictEqual({});

    for (const key of Object.keys(rljson)) {
      expect(key.toLowerCase().startsWith('wheel')).toBe(false);
      expect(key.toLowerCase().startsWith('carwheel')).toBe(false);
    }

    expect(
      (rljson.carCake as any)._data[0].layers.carWheelsLayer,
    ).toBeUndefined();
  });

  it('reports progress via onProgress while building a component', () => {
    // 250 items so progress reporting (throttled to ~100 calls per
    // component) exercises both the throttled-skip and the always-report-
    // the-last-item paths.
    const json = Array.from({ length: 250 }, (_, i) => ({
      id: `car${i}`,
      model: 'X',
    }));

    const chart: DecomposeChart = {
      _sliceId: 'id',
      model: ['model'],
    };

    const calls: ConvertProgress[] = [];
    fromJson(json, chart, (progress) => calls.push(progress));

    expect(calls.length).toBeGreaterThan(0);
    expect(calls.length).toBeLessThan(json.length);
    expect(calls[0]).toEqual({ phase: 'model', processed: 1, total: 250 });
    expect(calls[calls.length - 1]).toEqual({
      phase: 'model',
      processed: 250,
      total: 250,
    });
  });
});

describe('Table configs that fit the data', () => {
  // Links every table to its table config, so the validator checks the
  // flags and the column types of each one.
  const linked = (rljson: any) => {
    const cfgs = new Map<string, string>(
      rljson.tableCfgs._data.map((cfg: any) => [cfg.key, cfg._hash]),
    );
    const result: any = {};
    for (const [key, table] of Object.entries<any>(rljson)) {
      if (key.startsWith('_')) continue;
      const cfg = cfgs.get(key);
      result[key] = cfg
        ? { ...table, _hash: undefined, _tableCfg: cfg }
        : table;
    }
    return result;
  };

  const validate = async (rljson: any) => {
    const v = new Validate();
    v.addValidator(new BaseValidator());
    return v.run(rljson);
  };

  it('pass the validator with every table linked to its config', async () => {
    const rljson = fromJson(exampleFromJsonJson, exampleFromJsonDecomposeSheet);
    expect(await validate(linked(rljson))).toStrictEqual({});
  });

  it('are shared where the converter defines them', () => {
    const rljson = fromJson(
      exampleFromJsonJson,
      exampleFromJsonDecomposeSheet,
    ) as any;
    const flags = (key: string) => {
      const { isRoot, isHead, isShared } = rljson.tableCfgs._data.find(
        (cfg: any) => cfg.key === key,
      );
      return { isRoot, isHead, isShared };
    };
    const shared = { isRoot: false, isHead: false, isShared: true };
    expect(flags('carSliceId')).toEqual(shared);
    expect(flags('carGeneral')).toEqual(shared);
    expect(flags('carWheels')).toEqual(shared);
  });

  describe('type a column the chart gives no type', () => {
    const typesOf = (json: Json[], chart: DecomposeChart) => {
      const rljson = fromJson(json, chart) as any;
      const cfg = rljson.tableCfgs._data.find(
        (c: any) => c.key === 'carGeneral',
      );
      return Object.fromEntries(cfg.columns.map((c: any) => [c.key, c.type]));
    };

    it('by the first value it finds', () => {
      const types = typesOf(
        [
          { id: 'a', model: 'X', year: null, electric: true },
          { id: 'b', model: 'Y', year: 2021, electric: false },
        ],
        {
          _sliceId: 'id',
          _name: 'Car',
          general: ['model', 'year', 'electric'],
        },
      );
      expect(types).toEqual({
        _hash: 'string',
        model: 'string',
        year: 'number',
        electric: 'boolean',
      });
    });

    it('as string when no item has a value', () => {
      const types = typesOf([{ id: 'a', model: 'X' }], {
        _sliceId: 'id',
        _name: 'Car',
        general: ['model', 'year'],
      });
      expect(types.year).toBe('string');
    });

    it('but keeps the type the chart gives', () => {
      const types = typesOf([{ id: 'a', year: 2021 }], {
        _sliceId: 'id',
        _name: 'Car',
        general: [{ origin: 'year', destination: 'year', type: 'string' }],
      });
      expect(types.year).toBe('string');
    });
  });
});

describe('findSliceIdCollisions', () => {
  it('returns an empty array when no row collides', () => {
    const json = [
      { id: 'car1', model: 'X' },
      { id: 'car2', model: 'Y' },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      model: ['model'],
    };

    expect(findSliceIdCollisions(json, chart)).toStrictEqual([]);
  });

  it('groups colliding rows into one summary per component, without warning', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const json = [
      { id: 'a', model: 'X' },
      { id: 'a', model: 'Y' },
      { id: 'a', model: 'Z' },
      { id: 'b', model: 'W' },
    ];

    const chart: DecomposeChart = {
      _sliceId: 'id',
      model: ['model'],
    };

    const collisions = findSliceIdCollisions(json, chart);

    expect(collisions).toStrictEqual([
      {
        chartName: undefined,
        componentKey: 'model',
        collidingSliceIds: ['a'],
      },
    ]);
    expect(warnSpy).not.toHaveBeenCalled();

    warnSpy.mockRestore();
  });

  it('restores console.warn even if fromJson throws', () => {
    const originalWarn = console.warn;

    // _types given without _name is a guard-clause error fromJson throws
    // before any collision detection runs.
    expect(() =>
      findSliceIdCollisions([{ id: 'a' }], {
        _types: [{ _path: 'x' }],
      } as DecomposeChart),
    ).toThrow('If subtypes are defined, _name must be provided!');
    expect(console.warn).toBe(originalWarn);
  });
});
