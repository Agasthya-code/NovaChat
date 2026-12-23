import { reportServerError } from '../services/errors.js'

/** Turns every error into JSON. Express recognises it by its four parameters. */
export function handleErrors(error, req, res, next) {
  if (res.headersSent) return next(error)
  // Bad input (for example broken JSON) carries a 4xx status. That is the
  // sender's mistake, so it must not be reported as a server failure.
  if (error.status >= 400 && error.status < 500) {
    const message = error.type === 'entity.parse.failed' ? 'The request body is not valid JSON.'
      : error.status === 413 ? 'The request is too large.'
        : 'The request is not valid.'
    return res.status(error.status).json({ error: message })
  }
  // The pattern, such as /users/:id, says where it happened without naming anyone.
  reportServerError(`${req.method} ${req.baseUrl}${req.route?.path ?? ''}`, error)
  res.status(500).json({ error: 'Something went wrong. Please try again.' })
}
