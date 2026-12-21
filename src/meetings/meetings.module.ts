import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { MeetingsController } from './meetings.controller.js';
import { MeetingsService } from './meetings.service.js';
import { CalcomMeetingLinkProvider } from './providers/calcom-meeting-link.provider.js';
import {
  MEETING_LINK_PROVIDER,
  type MeetingLinkProvider,
} from './providers/meeting-link-provider.interface.js';

const NOOP_MEETING_LINK_PROVIDER: MeetingLinkProvider = {
  name: 'none',
  isConfigured: () => false,
  createMeetingLink: () =>
    Promise.resolve({ meetingLink: null, status: 'PENDING_LINK' }),
};

@Module({
  imports: [ConversationsModule],
  controllers: [MeetingsController],
  providers: [
    CalcomMeetingLinkProvider,
    {
      provide: MEETING_LINK_PROVIDER,
      inject: [ConfigService, CalcomMeetingLinkProvider],
      useFactory: (
        configService: ConfigService,
        calcomProvider: CalcomMeetingLinkProvider,
      ): MeetingLinkProvider => {
        const selected = (
          configService.get<string>('MEETING_LINK_PROVIDER') || 'none'
        )
          .trim()
          .toLowerCase();

        switch (selected) {
          case 'calcom':
            return calcomProvider;
          case 'none':
          case '':
            return NOOP_MEETING_LINK_PROVIDER;
          default:
            throw new Error(
              `Unsupported MEETING_LINK_PROVIDER "${selected}". Supported: calcom, none.`,
            );
        }
      },
    },
    MeetingsService,
  ],
  exports: [MeetingsService],
})
export class MeetingsModule {}

