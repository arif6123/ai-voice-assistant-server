import { Module } from '@nestjs/common';
import { EmailDeliveryService } from './email-delivery.service.js';
import { IcsGeneratorService } from './ics-generator.service.js';

@Module({
  providers: [IcsGeneratorService, EmailDeliveryService],
  exports: [IcsGeneratorService, EmailDeliveryService],
})
export class MailModule {}
