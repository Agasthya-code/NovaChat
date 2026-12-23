import { TEAM } from '../lib/brand'

/** What NovaChat keeps and what the owner can see. Change this text whenever that changes. */
export function PrivacyNote() {
  return (
    <div className="privacy-note">
      <p>{TEAM} is the name for the owner of NovaChat, who looks after safety, reports and bugs.</p>
      <h3>Your messages</h3>
      <p>Your chats are saved on your own device. The server keeps a message only until it is delivered, or for 30 days at most. {TEAM} cannot open your chats. Messages are not end-to-end encrypted, so whoever runs the server could technically read one that is still waiting.</p>
      <h3>Reports</h3>
      <p>When someone reports a person, NovaChat asks them whether {TEAM} may see that chat. If they allow it, {TEAM} sees up to 50 messages of it, from both people. If they do not, the report is sent without the chat. These copies are deleted after 90 days.</p>
      <h3>What {TEAM} sees about your account</h3>
      <ul>
        <li>Your name, username, bio, email and the day you joined.</li>
        <li>When you were last here, how long you used NovaChat, and how many messages you sent. Not what they say or who they are for. The numbers for each day are deleted after 90 days.</li>
        <li>How much space your chats take on the device you used last.</li>
        <li>Your approximate area, only if you switch it on.</li>
      </ul>
      <h3>Errors</h3>
      <p>If the app breaks, it sends the technical error, the kind of browser and the place in the code. It does not send your name, and the server removes text that could be private.</p>
      <h3>Deleting your account</h3>
      <p>Ask {TEAM} with “Report a bug”. Your account, chats and numbers are then removed from the server.</p>
    </div>
  )
}
