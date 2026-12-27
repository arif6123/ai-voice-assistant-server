import { Global, Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import { AssistantsController } from './assistants.controller.js';
import { AssistantsService } from './assistants.service.js';
import { TenantOriginGuard } from './guards/tenant-origin.guard.js';
import { PromptCompilerService } from './prompt-compiler.service.js';
import { TenantCacheService } from './tenant-cache.service.js';

@Global()
@Module({
  imports: [MailModule],
  controllers: [AssistantsController],
  providers: [
    AssistantsService,
    PromptCompilerService,
    TenantCacheService,
    TenantOriginGuard,
  ],
  exports: [
    AssistantsService,
    PromptCompilerService,
    TenantCacheService,
    TenantOriginGuard,
  ],
})
export class AssistantsModule {}
