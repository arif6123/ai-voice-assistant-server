import { describe, expect, it } from 'vitest';
import { IcsGeneratorService } from './ics-generator.service.js';

describe('IcsGeneratorService', () => {
  const generator = new IcsGeneratorService();

  it('generates a valid RFC 5545 VCALENDAR invite', () => {
    const ics = generator.generate({
      uid: 'mtg_123',
      title: 'Velotexa — Discovery Call',
      description: 'Project scope review',
      startDate: new Date('2026-12-28T10:00:00Z'),
      durationMinutes: 30,
      organizerName: 'Velotexa IT Solution',
      organizerEmail: 'sales@velotexa.com',
      attendeeName: 'Nusrat Jahan',
      attendeeEmail: 'nusrat@example.com',
      meetingUrl: 'https://meet.google.com/velotexa-room',
    });

    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('DTSTART:20261228T100000Z');
    expect(ics).toContain('DTEND:20261228T103000Z');
    expect(ics).toContain('ORGANIZER;CN="Velotexa IT Solution":mailto:sales@velotexa.com');
    expect(ics).toContain('URL:https://meet.google.com/velotexa-room');
    expect(ics).toContain('END:VCALENDAR');
  });
});
