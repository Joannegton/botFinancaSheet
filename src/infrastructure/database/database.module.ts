import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GastoEntity } from './entities/gasto.entity';
import { CategoriaEntity } from './entities/categoria.entity';
import { FormaPagamentoEntity } from './entities/forma-pagamento.entity';
import { ConfigEntity } from './entities/config.entity';
import { GastoTypeOrmRepository } from './repositories/gasto.typeorm.repository';
import { CategoriasTypeOrmRepository } from './repositories/categorias.typeorm.repository';
import { FormasPagamentoTypeOrmRepository } from './repositories/formas-pagamento.typeorm.repository';
import { ConfigTypeOrmRepository } from './repositories/config.typeorm.repository';

const entities = [GastoEntity, CategoriaEntity, FormaPagamentoEntity, ConfigEntity];

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const databaseUrl = config.get<string>('DATABASE_URL');
        const synchronize = config.get<string>('DB_SYNCHRONIZE', 'false') === 'true';
        const logging = config.get<string>('DB_LOGGING', 'false') === 'true';

        if (databaseUrl) {
          return {
            type: 'postgres' as const,
            url: databaseUrl,
            entities,
            synchronize,
            logging,
          };
        }

        return {
          type: 'postgres' as const,
          host: config.get<string>('DB_HOST', 'postgres-central'),
          port: parseInt(config.get<string>('DB_PORT', '5432'), 10),
          username: config.get<string>('DB_USERNAME'),
          password: config.get<string>('DB_PASSWORD'),
          database: config.get<string>('DB_NAME'),
          entities,
          synchronize,
          logging,
        };
      },
    }),
    TypeOrmModule.forFeature(entities),
  ],
  providers: [
    GastoTypeOrmRepository,
    CategoriasTypeOrmRepository,
    FormasPagamentoTypeOrmRepository,
    ConfigTypeOrmRepository,
  ],
  exports: [
    TypeOrmModule,
    GastoTypeOrmRepository,
    CategoriasTypeOrmRepository,
    FormasPagamentoTypeOrmRepository,
    ConfigTypeOrmRepository,
  ],
})
export class DatabaseModule {}
