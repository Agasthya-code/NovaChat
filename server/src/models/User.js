import { model, Schema } from 'mongoose'

const userSchema = new Schema({
  _id: String,
  name: { type: String, required: true },
  username: { type: String, required: true, lowercase: true, unique: true },
  email: { type: String, required: true, lowercase: true, unique: true },
  passwordHash: { type: String, required: true },
  avatar: { type: String, required: true },
  bio: { type: String, default: '' },
  role: { type: String, enum: ['user', 'owner'], default: 'user' },
  suspendedAt: { type: Date, default: null },
  // Numbers for the owner's analytics. The privacy note in the app describes each of them.
  activeSeconds: { type: Number, default: 0 },
  messagesSent: { type: Number, default: 0 },
  lastSeenAt: { type: Date, default: null },
  /** How much chat history the last used device keeps. Only that device knows, so it reports the size. */
  device: { type: new Schema({ chatBytes: Number, chatMessages: Number, reportedAt: Date }, { _id: false }), default: null },
  /** Only for people who switched it on. Rounded to about 11 km before it leaves their device. */
  location: { type: new Schema({ latitude: Number, longitude: Number, updatedAt: Date }, { _id: false }), default: null },
  tokenVersion: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now, index: true },
}, { versionKey: false })
// The database itself refuses a second owner.
userSchema.index({ role: 1 }, { unique: true, partialFilterExpression: { role: 'owner' } })

export const User = model('User', userSchema)
