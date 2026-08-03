import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { DashboardAuthGuard } from './dashboard-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * POST /auth/login
   *
   * Autenticación para humanos. Emite tokens JWT en cookies httpOnly + secure + sameSite: strict.
   * NUNCA retorna los JWT en el body para prevenir que el frontend los guarde en localStorage
   * (protección contra ataques XSS mediante JavaScript).
   */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { user, accessToken, refreshToken } = await this.authService.login(
      dto.email,
      dto.password,
    );

    this.setTokenCookies(res, accessToken, refreshToken);

    return {
      message: 'Inicio de sesión exitoso',
      user,
    };
  }

  /**
   * POST /auth/refresh
   *
   * Intercambia un refresh token de la cookie por un nuevo par de tokens con rotación activa.
   */
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const oldRefreshToken = req.cookies?.refreshToken;
    if (!oldRefreshToken) {
      throw new UnauthorizedException('Cookie refreshToken no provista');
    }

    const { user, accessToken, refreshToken } = await this.authService.refresh(
      oldRefreshToken,
    );

    this.setTokenCookies(res, accessToken, refreshToken);

    return {
      message: 'Token renovado exitosamente',
      user,
    };
  }

  /**
   * POST /auth/change-password
   *
   * Actualiza la contraseña e invalida al instante todas las sesiones previas en todos
   * los dispositivos del usuario mediante el incremento de tokenVersion.
   */
  @Post('change-password')
  @UseGuards(DashboardAuthGuard)
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Req() req: any,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, accessToken, refreshToken } = await this.authService.changePassword(
      req.user.id,
      dto.currentPassword,
      dto.newPassword,
    );

    // Renovamos cookies en el dispositivo actual con el nuevo tokenVersion para no desconectar al autor
    this.setTokenCookies(res, accessToken, refreshToken);

    return {
      message: 'Contraseña modificada y sesiones previas revocadas exitosamente',
      user,
    };
  }

  /**
   * POST /auth/logout
   *
   * Revoca la sesión en el servidor y limpia las cookies del cliente.
   */
  @Post('logout')
  @UseGuards(DashboardAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: any, @Res({ passthrough: true }) res: Response) {
    if (req.user?.id) {
      await this.authService.logout(req.user.id);
    }

    res.clearCookie('accessToken');
    res.clearCookie('refreshToken');

    return {
      message: 'Sesión cerrada exitosamente',
    };
  }

  /**
   * GET /auth/me
   *
   * Devuelve la información de sesión actual para hidratación inicial del Dashboard.
   */
  @Get('me')
  @UseGuards(DashboardAuthGuard)
  async getProfile(@Req() req: any) {
    return {
      user: req.user,
    };
  }

  private setTokenCookies(res: Response, access: string, refresh: string) {
    const isProduction = process.env.NODE_ENV === 'production';

    res.cookie('accessToken', access, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'strict',
      maxAge: 15 * 60 * 1000, // 15 minutos
    });

    res.cookie('refreshToken', refresh, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 días
    });
  }
}
