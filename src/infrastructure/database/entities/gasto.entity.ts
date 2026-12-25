import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('gastos')
export class GastoEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'data_hora', type: 'timestamptz' })
  dataHora!: Date;

  @Column({ name: 'forma_pagamento', type: 'varchar', length: 100 })
  formaPagamento!: string;

  @Column({ name: 'tipo', type: 'varchar', length: 100 })
  tipo!: string;

  @Column({ name: 'valor', type: 'numeric', precision: 12, scale: 2 })
  valor!: string;

  @Column({ name: 'observacao', type: 'text', nullable: true })
  observacao!: string | null;
}
