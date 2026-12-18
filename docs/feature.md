# AI Voice Receptionist — Product Features

1. **Real-Time AI Voice Call**
   - Hands-free, phone-call-like two-way conversation with natural voice replies and interruption support (barge-in).

2. **Text Chat Mode ("Type instead")**
   - Visitors can type instead of speaking while using the same AI assistant and company knowledge.

3. **Company Knowledge Q&A**
   - Answers client questions about IT services, tech stack, typical timelines, pricing ranges, working hours, and process.

4. **AI Meeting Scheduling**
   - Collects client name, email, preferred date, time, and project topic during voice or chat and books a discovery call automatically.

5. **Live Captions & Full Transcript**
   - Real-time word-by-word captions during the call plus a full conversation transcript history.

6. **Scheduled Meetings & Link Status Tracking**
   - Stores booked meetings in one list so the team can review requests and track whether the meeting link has been emailed (`Pending Link` / `Link Sent`).

7. **Meeting Confirmation & Calendar Export**
   - Instant booking confirmation notification with date, time, and an `"Add to calendar"` (`.ics`) button.

8. **Quick Topic Suggestions**
   - One-click conversation starters (`Our services`, `Pricing`, `Book a meeting`).

9. **Call Controls & Keyboard Shortcut**
   - Live call timer, mute/unmute, end call, and `Space` key shortcut to start or mute.

10. **Graceful Error Recovery**
    - Calm inline error handling with `"Try again"` if microphone access is denied or the connection drops.

11. **Voice-Activated Graceful Call Ending (`end_call`)**
    - Automatically ends the call on both backend and frontend when the caller says goodbye or asks to hang up/cancel (in English, Bangla, etc.), letting the assistant finish speaking its goodbye before disconnecting cleanly.

---

### Optional / Future Features
12. **Automatic Email & Meeting Link Delivery** — Automatically email the client/team or generate a Google Meet / Zoom link upon booking.
13. **Database Persistence & Admin Dashboard** — Move from local JSON storage to PostgreSQL with an admin login.
14. **Phone Number (SIP / Twilio) Support** — Allow clients to call a real phone number.
