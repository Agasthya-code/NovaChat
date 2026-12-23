import mongoose from 'mongoose'
import { AdminAction } from '../models/AdminAction.js'
import { Conversation } from '../models/Conversation.js'
import { ErrorGroup } from '../models/ErrorGroup.js'
import { Message } from '../models/Message.js'
import { Report } from '../models/Report.js'
import { ReportEvidence } from '../models/ReportEvidence.js'
import { SiteSettings } from '../models/SiteSettings.js'
import { Usage } from '../models/Usage.js'
import { User } from '../models/User.js'

/** The address that Atlas shows names no database, and MongoDB would then use one called "test". */
const namesDatabase = uri => /^mongodb(\+srv)?:\/\/[^/]+\/[^?]/i.test(uri)

/** Connects, then makes sure every index exists. The unique ones stop duplicate accounts. */
export async function connectDatabase(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, maxPoolSize: 20, ...(namesDatabase(uri) ? {} : { dbName: 'novachat' }) })
  await Promise.all([User, Conversation, Message, Report, ReportEvidence, SiteSettings, AdminAction, Usage, ErrorGroup].map(model => model.init()))
}

export const closeDatabase = () => mongoose.disconnect()

/** A database address holds a password, so it must never reach the screen or a log file. */
export const hidePassword = text => String(text).replace(/(mongodb(?:\+srv)?:\/\/)[^@\s/]*@/gi, '$1***@')

export function explainConnectionError(error) {
  return [
    `[NovaChat] Could not connect to MongoDB: ${hidePassword(error.message)}`,
    'If you use Atlas, check that MONGODB_URI has the right user name and password,',
    'and that Network Access in Atlas allows the address of this computer or hosting service.',
  ].join('\n')
}

/** True when a unique field, such as the username, is already used by another document. */
export const isDuplicate = error => error?.code === 11000
