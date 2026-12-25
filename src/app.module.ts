import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthController } from './HealthController';
import { TelegramBotService } from '@infrastructure/bots/TelegramBotService';
import { MessageParser } from '@application/parsers/MessageParser';
import { RegistrarGasto } from '@application/use-cases/RegistrarGasto';
import { GerenciarCategorias } from '@application/use-cases/GerenciarCategorias';
import { GerenciarFormasPagamento } from '@application/use-cases/GerenciarFormasPagamento';
import { GerenciarConfig } from '@application/use-cases/GerenciarConfig';
import { SchedulerService } from '@application/services/SchedulerService';
import { DocumentacaoController } from './app/documentacao.controller';
import { HealthMonitorModule } from './health-monitor/health-monitor.module';
import { DatabaseModule } from '@infrastructure/database/database.module';
import { GastoTypeOrmRepository } from '@infrastructure/database/repositories/gasto.typeorm.repository';
import { CategoriasTypeOrmRepository } from '@infrastructure/database/repositories/categorias.typeorm.repository';
import { FormasPagamentoTypeOrmRepository } from '@infrastructure/database/repositories/formas-pagamento.typeorm.repository';
import { ConfigTypeOrmRepository } from '@infrastructure/database/repositories/config.typeorm.repository';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    DatabaseModule,
    HealthMonitorModule,
  ],
  controllers: [HealthController, DocumentacaoController],
  providers: [
    {
      provide: 'IGastoRepository',
      useExisting: GastoTypeOrmRepository,
    },
    {
      provide: 'ICategoriasRepository',
      useExisting: CategoriasTypeOrmRepository,
    },
    {
      provide: 'IFormasPagamentoRepository',
      useExisting: FormasPagamentoTypeOrmRepository,
    },
    {
      provide: 'IConfigRepository',
      useExisting: ConfigTypeOrmRepository,
    },
    TelegramBotService,
    RegistrarGasto,
    GerenciarCategorias,
    GerenciarFormasPagamento,
    GerenciarConfig,
    SchedulerService,
    MessageParser,
  ],
})
export class AppModule {}
