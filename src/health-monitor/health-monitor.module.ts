import { Module } from '@nestjs/common';
import { HealthMonitorService } from './health-monitor.service';
import { OpencodeSummaryService } from './opencode-summary.service';

@Module({
  providers: [HealthMonitorService, OpencodeSummaryService],
  exports: [HealthMonitorService],
})
export class HealthMonitorModule {}
