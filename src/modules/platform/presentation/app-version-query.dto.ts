import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export class AppVersionQueryDto {
  @ApiProperty({ enum: ['android', 'ios'] })
  @IsIn(['android', 'ios'])
  platform!: 'android' | 'ios';
}
