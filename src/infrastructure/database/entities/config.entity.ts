import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('config')
export class ConfigEntity {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({ name: 'dia_inicio', type: 'int' })
  diaInicio!: number;
}
