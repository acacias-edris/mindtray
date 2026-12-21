type KeyPath = string | string[] | null;

function readKey(value: unknown, keyPath: KeyPath): IDBValidKey {
  if (typeof keyPath === "string" && value && typeof value === "object") {
    return (value as Record<string, IDBValidKey>)[keyPath];
  }
  throw new Error(`Unsupported keyPath: ${String(keyPath)}`);
}

class MockDOMStringList {
  private items: string[];
  [index: number]: string;
  constructor(items: Iterable<string>) {
    this.items = [...items];
    this.items.forEach((item, idx) => {
      this[idx] = item;
    });
  }
  get length(): number {
    return this.items.length;
  }
  contains(name: string): boolean {
    return this.items.includes(name);
  }
  item(index: number): string | null {
    return this.items[index] ?? null;
  }
  [Symbol.iterator](): Iterator<string> {
    return this.items[Symbol.iterator]();
  }
}

class MockIDBRequest<T = unknown> {
  result: T = undefined as T;
  error: DOMException | null = null;
  readyState: IDBRequestReadyState = "pending";
  source: unknown = null;
  transaction: MockIDBTransaction | null = null;
  private listeners = new Map<string, Set<(ev: Event) => void>>();
  onsuccess: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;

  addEventListener(type: string, fn: (ev: Event) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }

  removeEventListener(type: string, fn: (ev: Event) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(ev: Event): boolean {
    if (ev.type === "success") this.onsuccess?.(ev);
    if (ev.type === "error") this.onerror?.(ev);
    for (const fn of this.listeners.get(ev.type) ?? []) {
      fn(ev);
    }
    return true;
  }

  succeed(result: T): void {
    this.result = result;
    this.readyState = "done";
    queueMicrotask(() => {
      this.dispatchEvent({ type: "success", target: this } as unknown as Event);
    });
  }
}

class MockIDBOpenDBRequest extends MockIDBRequest<MockIDBDatabase> {
  onupgradeneeded: ((ev: IDBVersionChangeEvent) => void) | null = null;
  onblocked: ((ev: Event) => void) | null = null;

  triggerUpgrade(oldVersion: number, newVersion: number, tx: MockIDBTransaction): void {
    this.transaction = tx;
    const ev = {
      type: "upgradeneeded",
      target: this,
      oldVersion,
      newVersion,
    } as unknown as IDBVersionChangeEvent;
    this.onupgradeneeded?.(ev);
    this.dispatchEvent(ev);
  }
}

interface IndexDef {
  name: string;
  keyPath: KeyPath;
  unique: boolean;
}

interface StoreData {
  name: string;
  keyPath: KeyPath;
  records: Map<string, unknown>;
  indexes: Map<string, IndexDef>;
}

function serializeKey(key: IDBValidKey): string {
  return `${typeof key}:${String(key)}`;
}

class MockIDBIndex {
  name: string;
  keyPath: KeyPath;
  unique: boolean;
  private store: MockIDBObjectStore;

  constructor(store: MockIDBObjectStore, def: IndexDef) {
    this.store = store;
    this.name = def.name;
    this.keyPath = def.keyPath;
    this.unique = def.unique;
  }

  getAll(query?: IDBValidKey): MockIDBRequest<unknown[]> {
    const req = new MockIDBRequest<unknown[]>();
    req.source = this;
    req.transaction = this.store.transaction;
    const all = [...this.store.data.records.values()];
    const filtered =
      query === undefined
        ? all
        : all.filter((rec) => {
            try {
              return readKey(rec, this.keyPath) === query;
            } catch {
              return false;
            }
          });
    req.succeed(filtered.map((item) => structuredClone(item)));
    return req;
  }
}

class MockIDBObjectStore {
  data: StoreData;
  transaction: MockIDBTransaction;

  constructor(data: StoreData, transaction: MockIDBTransaction) {
    this.data = data;
    this.transaction = transaction;
  }

  get name(): string {
    return this.data.name;
  }

  get keyPath(): KeyPath {
    return this.data.keyPath;
  }

  get indexNames(): MockDOMStringList {
    return new MockDOMStringList(this.data.indexes.keys());
  }

  createIndex(
    name: string,
    keyPath: string | string[],
    options?: IDBIndexParameters,
  ): MockIDBIndex {
    const def: IndexDef = {
      name,
      keyPath,
      unique: Boolean(options?.unique),
    };
    this.data.indexes.set(name, def);
    return new MockIDBIndex(this, def);
  }

  index(name: string): MockIDBIndex {
    const def = this.data.indexes.get(name);
    if (!def) throw new Error(`Index not found: ${name}`);
    return new MockIDBIndex(this, def);
  }

  get(key: IDBValidKey): MockIDBRequest<unknown> {
    const req = new MockIDBRequest<unknown>();
    req.source = this;
    req.transaction = this.transaction;
    const val = this.data.records.get(serializeKey(key));
    req.succeed(val === undefined ? undefined : structuredClone(val));
    return req;
  }

  getAll(): MockIDBRequest<unknown[]> {
    const req = new MockIDBRequest<unknown[]>();
    req.source = this;
    req.transaction = this.transaction;
    req.succeed(
      [...this.data.records.values()].map((item) => structuredClone(item)),
    );
    return req;
  }

  put(value: unknown, explicitKey?: IDBValidKey): MockIDBRequest<IDBValidKey> {
    const req = new MockIDBRequest<IDBValidKey>();
    req.source = this;
    req.transaction = this.transaction;
    const key = explicitKey ?? readKey(value, this.data.keyPath);
    this.data.records.set(serializeKey(key), structuredClone(value));
    this.transaction.touch();
    req.succeed(key);
    return req;
  }

  add(value: unknown, explicitKey?: IDBValidKey): MockIDBRequest<IDBValidKey> {
    return this.put(value, explicitKey);
  }

  delete(key: IDBValidKey): MockIDBRequest<undefined> {
    const req = new MockIDBRequest<undefined>();
    req.source = this;
    req.transaction = this.transaction;
    this.data.records.delete(serializeKey(key));
    this.transaction.touch();
    req.succeed(undefined);
    return req;
  }

  clear(): MockIDBRequest<undefined> {
    const req = new MockIDBRequest<undefined>();
    req.source = this;
    req.transaction = this.transaction;
    this.data.records.clear();
    this.transaction.touch();
    req.succeed(undefined);
    return req;
  }
}

class MockIDBTransaction {
  db: MockIDBDatabase;
  objectStoreNames: MockDOMStringList;
  mode: IDBTransactionMode;
  error: DOMException | null = null;
  private listeners = new Map<string, Set<(ev: Event) => void>>();
  private scheduled = false;
  oncomplete: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onabort: ((ev: Event) => void) | null = null;

  constructor(
    db: MockIDBDatabase,
    storeNames: string[],
    mode: IDBTransactionMode,
  ) {
    this.db = db;
    this.objectStoreNames = new MockDOMStringList(storeNames);
    this.mode = mode;
    this.touch();
  }

  touch(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      queueMicrotask(() => {
        this.dispatchEvent({ type: "complete", target: this } as unknown as Event);
      });
    });
  }

  objectStore(name: string): MockIDBObjectStore {
    const data = this.db.stores.get(name);
    if (!data) throw new Error(`Object store not found: ${name}`);
    return new MockIDBObjectStore(data, this);
  }

  addEventListener(type: string, fn: (ev: Event) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }

  removeEventListener(type: string, fn: (ev: Event) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(ev: Event): boolean {
    if (ev.type === "complete") this.oncomplete?.(ev);
    if (ev.type === "error") this.onerror?.(ev);
    if (ev.type === "abort") this.onabort?.(ev);
    for (const fn of this.listeners.get(ev.type) ?? []) {
      fn(ev);
    }
    return true;
  }
}

class MockIDBDatabase {
  name: string;
  version: number;
  stores: Map<string, StoreData>;
  private listeners = new Map<string, Set<(ev: Event) => void>>();

  constructor(name: string, version: number, stores: Map<string, StoreData>) {
    this.name = name;
    this.version = version;
    this.stores = stores;
  }

  get objectStoreNames(): MockDOMStringList {
    return new MockDOMStringList(this.stores.keys());
  }

  createObjectStore(
    name: string,
    options?: IDBObjectStoreParameters,
  ): MockIDBObjectStore {
    const data: StoreData = {
      name,
      keyPath: options?.keyPath ?? null,
      records: new Map(),
      indexes: new Map(),
    };
    this.stores.set(name, data);
    const tx = new MockIDBTransaction(this, [...this.stores.keys()], "versionchange");
    return new MockIDBObjectStore(data, tx);
  }

  transaction(
    storeNames: string | string[],
    mode: IDBTransactionMode = "readonly",
  ): MockIDBTransaction {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    return new MockIDBTransaction(this, names, mode);
  }

  close(): void {}

  addEventListener(type: string, fn: (ev: Event) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }

  removeEventListener(type: string, fn: (ev: Event) => void): void {
    this.listeners.get(type)?.delete(fn);
  }
}

const databases = new Map<string, { version: number; stores: Map<string, StoreData> }>();

export function installIndexedDbShim(): void {
  if (typeof globalThis.indexedDB !== "undefined") return;

  const factory = {
    open(name: string, version: number = 1) {
      const req = new MockIDBOpenDBRequest();
      queueMicrotask(() => {
        const existing = databases.get(name);
        const oldVersion = existing?.version ?? 0;
        const stores = existing?.stores ?? new Map<string, StoreData>();
        const db = new MockIDBDatabase(name, version, stores);
        req.result = db;

        if (version > oldVersion) {
          databases.set(name, { version, stores });
          const tx = new MockIDBTransaction(db, [...stores.keys()], "versionchange");
          req.triggerUpgrade(oldVersion, version, tx);
        } else if (!existing) {
          databases.set(name, { version, stores });
        }

        req.succeed(db);
      });
      return req;
    },
    deleteDatabase(name: string) {
      databases.delete(name);
      const req = new MockIDBRequest<undefined>();
      req.succeed(undefined);
      return req;
    },
  };

  Object.defineProperty(globalThis, "IDBRequest", {
    value: MockIDBRequest,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "IDBOpenDBRequest", {
    value: MockIDBOpenDBRequest,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "IDBDatabase", {
    value: MockIDBDatabase,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "IDBObjectStore", {
    value: MockIDBObjectStore,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "IDBIndex", {
    value: MockIDBIndex,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "IDBTransaction", {
    value: MockIDBTransaction,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "IDBCursor", {
    value: class MockIDBCursor {},
    configurable: true,
    writable: true,
  });

  Object.defineProperty(globalThis, "indexedDB", {
    value: factory,
    configurable: true,
    writable: true,
  });
}

installIndexedDbShim();
