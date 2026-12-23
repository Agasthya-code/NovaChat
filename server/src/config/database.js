import mongoose from 'mongoose'
import { Conversation } from '../models/Conversation.js'
import { Message } from '../models/Message.js'
import { Report } from '../models/Report.js'
import { User } from '../models/User.js'

/** Connects, then makes sure every index exists. The unique ones stop duplicate accounts. */
export async function connectDatabase(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, maxPoolSize: 20 })
  await Promise.all([User, Conversation, Message, Report].map(model => model.init()))
}

export const closeDatabase = () => mongoose.disconnect()

/** A database address holds a password, so it must never reach the screen or a log file. */
export const hidePassword = text => String(text).replace(/(mongodb(?:\+srv)?:\/\/)[^@\s/]*@/gi, '$1***@')

export function explainConnectionError(error) {
  return [
    `[NovaChat] Could not connect to MongoDB: ${hidePassword(error.message)}`,
    'If you use Atlas, check that MONGODB_URI in server/.env has the right user name and password,',
    'and that Network Access in Atlas allows your current IP address.',
  ].join('\n')
}

/** True when a unique field, such as the username, is already used by another document. */
export const isDuplicate = error => error?.code === 11000
