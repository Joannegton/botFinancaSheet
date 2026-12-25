import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ICategoriasRepository } from '@domain/repositories/ICategoriasRepository';
import { CategoriaEntity } from '../entities/categoria.entity';

@Injectable()
export class CategoriasTypeOrmRepository implements ICategoriasRepository {
  constructor(
    @InjectRepository(CategoriaEntity)
    private readonly repo: Repository<CategoriaEntity>,
  ) {}

  async salvar(categoria: string): Promise<void> {
    const nome = categoria.toLowerCase().trim();
    const exists = await this.repo.findOne({ where: { nome } });
    if (exists) {
      throw new Error(`Categoria ${nome} já existe`);
    }
    await this.repo.save(this.repo.create({ nome }));
  }

  async buscarTodas(): Promise<string[]> {
    const rows = await this.repo.find({ order: { id: 'ASC' } });
    return rows.map((r) => r.nome).filter(Boolean);
  }

  async existe(categoria: string): Promise<boolean> {
    const nome = categoria.toLowerCase().trim();
    const found = await this.repo.findOne({ where: { nome } });
    return !!found;
  }

  async salvarTodas(categorias: string[]): Promise<void> {
    await this.repo.manager.transaction(async (manager) => {
      await manager.clear(CategoriaEntity);
      if (categorias.length === 0) return;
      const entities = categorias.map((c) =>
        manager.create(CategoriaEntity, { nome: c.toLowerCase().trim() }),
      );
      await manager.save(entities);
    });
  }
}
