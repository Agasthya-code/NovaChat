import type { Message } from '../services/types'

// Messages are kept in IndexedDB, a small database inside the browser. Each user
// has a separate one, so two people who share a browser never see each other's chats.
const STORE = 'messages'

/** 'save' keeps chats on this device. 'clear' forgets them when the page closes. */
export type KeepMode = 'save' | 'clear'

const modeKey = (userId: string) => `novachat-keep-chats:${userId}`
export const readKeepMode = (userId: string): KeepMode => localStorage.getItem(modeKey(userId)) === 'clear' ? 'clear' : 'save'
export const writeKeepMode = (userId: string, mode: KeepMode) => localStorage.setItem(modeKey(userId), mode)

function openDatabase(userId: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(`novachat-${userId}`, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: ['conversationId', 'id'] })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function createDeviceStore(userId: string) {
  let opened: Promise<IDBDatabase> | undefined
  const open = () => {
    opened ??= openDatabase(userId)
    opened.catch(() => { opened = undefined }) // try again next time
    return opened
  }

  /** Runs one transaction. It resolves only after the browser has really saved the change. */
  async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void) {
    const transaction = (await open()).transaction(STORE, mode)
    return new Promise<T | undefined>((resolve, reject) => {
      const request = work(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request?.result)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  }

  return {
    load: async () => await run<Message[]>('readonly', store => store.getAll()) ?? [],
    // put() would replace an existing message, so ids that are already saved are left alone.
    save: (messages: Message[]) => run('readwrite', store => {
      for (const message of messages) {
        const existing = store.getKey([message.conversationId, message.id])
        existing.onsuccess = () => { if (existing.result === undefined) store.put(message) }
      }
    }),
    remove: (messages: Message[]) => run('readwrite', store => {
      for (const message of messages) store.delete([message.conversationId, message.id])
    }),
    // An array sorts after every string, so this range covers all messages of one chat.
    removeChat: (conversationId: string) => run('readwrite', store => { store.delete(IDBKeyRange.bound([conversationId], [conversationId, []])) }),
    removeAll: () => run('readwrite', store => { store.clear() }),
  }
}
