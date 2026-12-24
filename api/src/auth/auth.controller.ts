import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsNumber, IsOptional, IsString, MinLength } from 'class-validator';
import { CurrentActor, CustomerAllowed, Public, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { AuthService } from './auth.service';

class LoginDto { @IsString() phone: string; @IsString() password: string; }
class SignupDto { @IsString() @MinLength(2) name: string; @IsString() phone: string; @IsOptional() @IsString() address?: string; @IsOptional() @IsNumber() pinLat?: number; @IsOptional() @IsNumber() pinLng?: number; }
class OtpRequestDto { @IsIn(['staff', 'customer']) audience: 'staff' | 'customer'; @IsString() phone: string; @IsIn(['first-login', 'reset']) purpose: 'first-login' | 'reset'; }
class OtpVerifyDto { @IsIn(['staff', 'customer']) audience: 'staff' | 'customer'; @IsString() phone: string; @IsString() code: string; @IsString() newPassword: string; }
class RefreshDto { @IsString() refreshToken: string; }
class FirstPwDto { @IsString() phone: string; @IsString() temporaryPassword: string; @IsString() newPassword: string; }
class ChangePwDto { @IsString() currentPassword: string; @IsString() newPassword: string; }

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public() @Post('staff/login') @HttpCode(200) staffLogin(@Body() d: LoginDto) { return this.auth.staffLogin(d.phone, d.password); }
  @Public() @Post('customer/login') @HttpCode(200) customerLogin(@Body() d: LoginDto) { return this.auth.customerLogin(d.phone, d.password); }
  /** Replaces the temporary password from the owner, then signs in. */
  @Public() @Post('customer/first-password') @HttpCode(200) firstPassword(@Body() d: FirstPwDto) { return this.auth.setFirstPassword(d.phone, d.temporaryPassword, d.newPassword); }
  @Public() @Post('customer/signup') signup(@Body() d: SignupDto) { return this.auth.customerSignup(d); }
  @Public() @Post('otp/request') @HttpCode(200) otpRequest(@Body() d: OtpRequestDto) { return this.auth.requestOtp(d.audience, d.phone, d.purpose); }
  @Public() @Post('otp/verify') @HttpCode(200) otpVerify(@Body() d: OtpVerifyDto) { return this.auth.verifyOtp(d.audience, d.phone, d.code, d.newPassword); }
  @Public() @Post('refresh') @HttpCode(200) refresh(@Body() d: RefreshDto) { return this.auth.refresh(d.refreshToken); }
  @Public() @Post('logout') @HttpCode(200) logout(@Body() d: RefreshDto) { return this.auth.logout(d.refreshToken); }

  @ApiBearerAuth() @Get('me') @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP', 'RIDER') @CustomerAllowed()
  me(@CurrentActor() a: Actor) { return this.auth.me(a); }

  @ApiBearerAuth() @Post('password') @HttpCode(200) @Roles('OWNER', 'ADMIN', 'ACCOUNTANT', 'BRANCH_REP', 'RIDER') @CustomerAllowed()
  changePassword(@CurrentActor() a: Actor, @Body() d: ChangePwDto) { return this.auth.changePassword(a, d.currentPassword, d.newPassword); }
}
