import { Module } from '@nestjs/common';
import { GeminiSummaryService } from './gemini-summary.service';
import { HealthMonitorService } from './health-monitor.service';

@Module({
  providers: [HealthMonitorService, GeminiSummaryService],
  exports: [HealthMonitorService],
})
export class HealthMonitorModule {}
