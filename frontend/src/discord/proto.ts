import { marketingMessages, type MarketingProperties } from "./marketingProto";
import { enums, messages as settingsMessages, type ProtoField } from "./protoSchema";

const messages: Record<string, ProtoField[]> = { ...settingsMessages, ...marketingMessages };

const UTF8 = new TextEncoder();
const WRAPPERS: Record<string, string> = { BoolValue: "bool", StringValue: "string", UInt32Value: "uint32", UInt64Value: "uint64", Int32Value: "int32", Int64Value: "int64", FloatValue: "float", DoubleValue: "double", BytesValue: "bytes" };
const WIRE: Record<string, number> = { fixed64: 1, sfixed64: 1, double: 1, string: 2, bytes: 2, fixed32: 5, sfixed32: 5, float: 5 };

function varint(value: bigint): number[] {
  const out: number[] = [];
  let n = BigInt.asUintN(64, value);
  while (n > 127n) { out.push(Number(n & 127n) | 128); n >>= 7n; }
  out.push(Number(n));
  return out;
}

function scalar(type: string, value: unknown): number[] {
  if (type === "string") return [...UTF8.encode(String(value))];
  if (type === "bytes") return Array.from(atob(String(value)), (c) => c.charCodeAt(0));
  if (type === "bool") return [value ? 1 : 0];
  if (enums[type] != null) {
    const n = typeof value === "number" ? value : enums[type][String(value)];
    if (n == null) throw new Error(`Unknown ${type} enum value ${String(value)}`);
    return varint(BigInt(n));
  }
  const size = type.endsWith("64") || type === "double" ? 8 : 4;
  if (WIRE[type] === 1 || WIRE[type] === 5) {
    const buffer = new ArrayBuffer(size);
    const view = new DataView(buffer);
    if (type === "float") view.setFloat32(0, Number(value), true);
    else if (type === "double") view.setFloat64(0, Number(value), true);
    else if (size === 8) view.setBigUint64(0, BigInt.asUintN(64, BigInt(String(value))), true);
    else view.setUint32(0, Number(value), true);
    return [...new Uint8Array(buffer)];
  }
  const n = BigInt(String(value));
  return varint(type.startsWith("sint") ? (n << 1n) ^ (n >> 63n) : n);
}

function field(no: number, type: string, value: unknown): number[] {
  const wrapper = WRAPPERS[type.replace("google.protobuf.", "")];
  let bytes: number[];
  let wire: number;
  if (wrapper != null) {
    const v = value != null && typeof value === "object" && "value" in value ? value.value : value;
    bytes = field(1, wrapper, v);
    wire = 2;
  } else if (messages[type] != null) {
    bytes = encodeMessage(type, value as Record<string, unknown>);
    wire = 2;
  } else {
    bytes = scalar(type, value);
    wire = WIRE[type] ?? 0;
  }
  return [...varint(BigInt(no * 8 + wire)), ...(wire === 2 ? varint(BigInt(bytes.length)) : []), ...bytes];
}

function encodeField(f: ProtoField, value: unknown): number[] {
  if (f.key != null) return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => {
    const item = [...field(1, f.key ?? "string", k), ...field(2, f.type, v)];
    return [...varint(BigInt(f.no * 8 + 2)), ...varint(BigInt(item.length)), ...item];
  });
  if (f.repeated && Array.isArray(value)) {
    if (f.packed && (WIRE[f.type] ?? 0) !== 2 && messages[f.type] == null) {
      const packed = value.flatMap((v) => scalar(f.type, v));
      return packed.length === 0 ? [] : [...varint(BigInt(f.no * 8 + 2)), ...varint(BigInt(packed.length)), ...packed];
    }
    return value.flatMap((v) => field(f.no, f.type, v));
  }
  return field(f.no, f.type, value);
}

function encodeMessage(type: string, value: Record<string, unknown>): number[] {
  const out: number[] = [];
  for (const f of messages[type] ?? []) {
    const v = value[f.name];
    if (v == null) continue;
    out.push(...encodeField(f, v));
  }
  return out;
}

export function settingsProto(settings: Record<string, unknown>, type: 1 | 2 = 1): string {
  const bytes = encodeMessage(type === 1 ? "PreloadedUserSettings" : "FrecencyUserSettings", settings);
  return btoa(String.fromCharCode(...bytes));
}

class ProtoReader {
  position = 0;
  constructor(readonly bytes: Uint8Array) {}
  varint(): bigint {
    let value = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      if (this.position >= this.bytes.length) throw new Error("Truncated protobuf varint");
      const byte = this.bytes[this.position++];
      value |= BigInt(byte & 127) << shift;
      if (byte < 128) return value;
    }
    throw new Error("Invalid protobuf varint");
  }
  take(length: number): Uint8Array {
    if (!Number.isSafeInteger(length) || length < 0 || this.position + length > this.bytes.length) throw new Error("Truncated protobuf field");
    const bytes = this.bytes.subarray(this.position, this.position + length);
    this.position += length;
    return bytes;
  }
  skip(wire: number): void {
    switch (wire) {
      case 0: this.varint(); break;
      case 1: this.take(8); break;
      case 2: this.take(Number(this.varint())); break;
      case 5: this.take(4); break;
      default: throw new Error("Unsupported protobuf wire type");
    }
  }
  scalar(type: string, wire: number): unknown {
    if (wire !== (WIRE[type] ?? 0)) throw new Error("Mismatched protobuf wire type");
    if (wire === 2) {
      const bytes = this.take(Number(this.varint()));
      return type === "bytes" ? btoa(String.fromCharCode(...bytes)) : new TextDecoder().decode(bytes);
    }
    if (wire === 0) {
      const raw = this.varint();
      if (type === "bool") return raw !== 0n;
      const value = type.startsWith("sint") ? (raw >> 1n) ^ -(raw & 1n) : type.startsWith("int") ? BigInt.asIntN(type === "int32" ? 32 : 64, raw) : raw;
      return type.endsWith("64") ? String(value) : Number(value);
    }
    const bytes = this.take(wire === 1 ? 8 : 4), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    switch (type) {
      case "float": return view.getFloat32(0, true);
      case "double": return view.getFloat64(0, true);
      case "fixed64": return String(view.getBigUint64(0, true));
      case "sfixed64": return String(view.getBigInt64(0, true));
      case "sfixed32": return view.getInt32(0, true);
      default: return view.getUint32(0, true);
    }
  }
}

function decodeValue(reader: ProtoReader, type: string, wire: number): unknown {
  const wrapper = WRAPPERS[type.replace("google.protobuf.", "")];
  if (wrapper || messages[type]) {
    if (wire !== 2) throw new Error("Mismatched protobuf message");
    const bytes = reader.take(Number(reader.varint()));
    if (!wrapper) return decodeMessage(type, bytes);
    const child = new ProtoReader(bytes);
    let value: unknown = wrapper === "bool" ? false : wrapper === "string" || wrapper === "bytes" ? "" : wrapper.endsWith("64") ? "0" : 0;
    while (child.position < bytes.length) {
      const tag = Number(child.varint());
      if (tag >> 3 === 1) value = child.scalar(wrapper, tag & 7);
      else child.skip(tag & 7);
    }
    return value;
  }
  return reader.scalar(type, wire);
}

function decodeMessage(type: string, bytes: Uint8Array): Record<string, unknown> {
  const output: Record<string, unknown> = {}, reader = new ProtoReader(bytes);
  const fields = messages[type];
  if (!fields) throw new Error(`Unknown protobuf message ${type}`);
  while (reader.position < bytes.length) {
    const tag = Number(reader.varint()), wire = tag & 7;
    const field = fields.find((value) => value.no === tag >> 3);
    if (!field) { reader.skip(wire); continue; }
    if (field.key) {
      if (wire !== 2) throw new Error("Mismatched protobuf map");
      const entry = new ProtoReader(reader.take(Number(reader.varint())));
      let key = "", value: unknown;
      while (entry.position < entry.bytes.length) {
        const tag = Number(entry.varint());
        if (tag >> 3 === 1) key = String(decodeValue(entry, field.key, tag & 7));
        else if (tag >> 3 === 2) value = decodeValue(entry, field.type, tag & 7);
        else entry.skip(tag & 7);
      }
      const map = (output[field.name] ?? {}) as Record<string, unknown>;
      Object.defineProperty(map, key, { value, enumerable: true, configurable: true, writable: true });
      output[field.name] = map;
    } else if (field.repeated) {
      const list = (output[field.name] ?? []) as unknown[];
      if (field.packed && wire === 2 && (WIRE[field.type] ?? 0) !== 2 && !messages[field.type]) {
        const packed = new ProtoReader(reader.take(Number(reader.varint())));
        while (packed.position < packed.bytes.length) list.push(decodeValue(packed, field.type, WIRE[field.type] ?? 0));
      } else list.push(decodeValue(reader, field.type, wire));
      output[field.name] = list;
    } else output[field.name] = decodeValue(reader, field.type, wire);
  }
  return output;
}

const decodeBytes = (encoded: string) => Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));

export function decodeSettingsProto(encoded: string, type: 1 | 2 = 1): Record<string, unknown> {
  return decodeMessage(type === 1 ? "PreloadedUserSettings" : "FrecencyUserSettings", decodeBytes(encoded));
}

export function decodeMarketingProto(encoded: string): MarketingProperties {
  return decodeMessage("MarketingProperties", decodeBytes(encoded.replaceAll("-", "+").replaceAll("_", "/")));
}

export function marketingProto(properties: MarketingProperties): string {
  return btoa(String.fromCharCode(...encodeMessage("MarketingProperties", properties as Record<string, unknown>)));
}
