import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IFormasPagamentoRepository } from '@domain/repositories/IFormasPagamentoRepository';
import { FormaPagamentoEntity } from '../entities/forma-pagamento.entity';

@Injectable()
export class FormasPagamentoTypeOrmRepository implements IFormasPagamentoRepository {
  constructor(
    @InjectRepository(FormaPagamentoEntity)
    private readonly repo: Repository<FormaPagamentoEntity>,
  ) {}

  async salvar(forma: string): Promise<void> {
    const nome = forma.toLowerCase().trim();
    const exists = await this.repo.findOne({ where: { nome } });
    if (exists) {
      throw new Error(`Forma de pagamento ${nome} já existe`);
    }
    await this.repo.save(this.repo.create({ nome }));
  }

  async buscarTodas(): Promise<string[]> {
    const rows = await this.repo.find({ order: { id: 'ASC' } });
    return rows.map((r) => r.nome).filter(Boolean);
  }

  async existe(forma: string): Promise<boolean> {
    const nome = forma.toLowerCase().trim();
    const found = await this.repo.findOne({ where: { nome } });
    return !!found;
  }

  async salvarTodas(formas: string[]): Promise<void> {
    await this.repo.manager.transaction(async (manager) => {
      await manager.clear(FormaPagamentoEntity);
      if (formas.length === 0) return;
      const entities = formas.map((f) =>
        manager.create(FormaPagamentoEntity, { nome: f.toLowerCase().trim() }),
      );
      await manager.save(entities);
    });
  }
}
