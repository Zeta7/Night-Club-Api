import { OptionalField } from '../../../shared/presentation/dto-fields';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  IsUUID,
  Min,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ValidateCodeItemDto {
  /** `ProductDeliveryItem.id` — which line of a multi-product QR this confirms. */
  @IsUUID()
  id!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class ValidateCodeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2048)
  code!: string;

  @OptionalField()
  @IsString()
  @MaxLength(2048)
  qrCode?: string;

  @OptionalField()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  confirm?: boolean;

  /**
   * Confirms a pending PAGO_PRESENCIAL payment (charges the order), independent
   * of `confirm` (which confirms the actual delivery/redemption). Sending both
   * in the same call charges and redeems together, like a single-tap shortcut.
   */
  @OptionalField()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  confirmPayment?: boolean;

  /**
   * Partial redemption for a PRODUCT delivery: only these items/quantities are
   * confirmed instead of everything still pending. Omit to keep the default
   * all-at-once behavior (required for TICKET/PROMOTION and venue payment).
   */
  @OptionalField()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ValidateCodeItemDto)
  items?: ValidateCodeItemDto[];
}
