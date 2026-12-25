import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IGastoRepository } from '@domain/repositories/IGastoRepository';
import { Gasto } from '@domain/entities/Gasto';
import { FormaPagamento } from '@domain/value-objects/FormaPagamento';
import { TipoGasto } from '@domain/value-objects/TipoGasto';
import { Valor } from '@domain/value-objects/Valor';
import { GastoEntity } from '../entities/gasto.entity';

@Injectable()
export class GastoTypeOrmRepository implements IGastoRepository {
  constructor(
    @InjectRepository(GastoEntity)
    private readonly repo: Repository<GastoEntity>,
  ) {}

  async salvar(gasto: Gasto): Promise<void> {
    const entity = this.repo.create({
      dataHora: gasto.dataHora,
      formaPagamento: gasto.formaPagamento.toString(),
      tipo: gasto.tipo.toString(),
      valor: gasto.valor.toNumber().toFixed(2),
      observacao: gasto.observacao ?? null,
    });
    await this.repo.save(entity);
  }

  async buscarTodos(): Promise<Gasto[]> {
    const rows = await this.repo.find({ order: { dataHora: 'ASC' } });
    return rows.map(
      (r) =>
        new Gasto(
          new Date(r.dataHora),
          new FormaPagamento(r.formaPagamento),
          new TipoGasto(r.tipo),
          new Valor(Number(r.valor)),
          r.observacao ?? undefined,
        ),
    );
  }
}
