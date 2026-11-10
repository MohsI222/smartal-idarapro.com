import { EventEmitter } from "node:events";

const eventEmitter = new EventEmitter();

export function emitDatabaseChange(event: string, table: string, data: any) {
  console.log("[eventEmitter] Emitting db_change:", { event, table, data });
  const payload = { event, table, ...data };
  console.log("[eventEmitter] Current listeners before emit:", eventEmitter.listenerCount("db_change"));
  eventEmitter.emit("db_change", payload);
  console.log("[eventEmitter] Emit completed, listeners after:", eventEmitter.listenerCount("db_change"));
}

export { eventEmitter };
