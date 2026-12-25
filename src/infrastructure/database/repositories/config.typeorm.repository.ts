import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IConfigRepository } from '@domain/repositories/IConfigRepository';
import { ConfigEntity } from '../entities/config.entity';

@Injectable()
export class ConfigTypeOrmRepository implements IConfigRepository {
  constructor(
    @InjectRepository(ConfigEntity)
    private readonly repo: Repository<ConfigEntity>,
  ) {}

  async salvarConfig(userId: number, diaInicio: number): Promise<void> {
    const existing = await this.repo.findOne({ where: { userId: String(userId) } });
    if (existing) {
      existing.diaInicio = diaInicio;
      await this.repo.save(existing);
      return;
    }
    await this.repo.save(this.repo.create({ userId: String(userId), diaInicio }));
  }

  async obterConfig(userId: number): Promise<number | null> {
    const row = await this.repo.findOne({ where: { userId: String(userId) } });
    return row ? row.diaInicio : null;
  }

  async atualizarConfig(userId: number, diaInicio: number): Promise<void> {
    const row = await this.repo.findOne({ where: { userId: String(userId) } });
    if (!row) {
      throw new Error(`Config não encontrada para userId=${userId}`);
    }
    row.diaInicio = diaInicio;
    await this.repo.save(row);
  }
}
