import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('formas_pagamento')
export class FormaPagamentoEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'nome', type: 'varchar', length: 100, unique: true })
  nome!: string;
}
