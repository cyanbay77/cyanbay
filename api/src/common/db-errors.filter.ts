import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';

/**
 * Turns database rule violations into clear API errors:
 *   DAY_CLOSED   -> 423 Locked
 *   UNBALANCED   -> 422
 *   unique phone/code -> 409
 */
@Catch()
export class DbErrorsFilter implements ExceptionFilter {
  private log = new Logger('Errors');
  catch(err: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    if (err instanceof HttpException) {
      const r = err.getResponse();
      return res.status(err.getStatus()).json(typeof r === 'string' ? { statusCode: err.getStatus(), message: r } : r);
    }
    const msg = String(err?.message || '') + ' ' + String(err?.cause?.message || '') + ' ' + JSON.stringify(err?.meta || {});
    if (msg.includes('DAY_CLOSED')) {
      const m = msg.match(/DAY_CLOSED: ([^;]+);/);
      return res.status(HttpStatus.LOCKED).json({ statusCode: 423, error: 'DAY_CLOSED', message: (m ? m[1] : 'That day is closed') + '. The owner must reopen it first.' });
    }
    if (msg.includes('UNBALANCED')) return res.status(422).json({ statusCode: 422, error: 'UNBALANCED', message: 'The entry does not balance: debits must equal credits.' });
    if (err?.code === 'P2002' || msg.includes('Unique constraint') || msg.includes('duplicate key')) {
      return res.status(HttpStatus.CONFLICT).json({ statusCode: 409, error: 'DUPLICATE', message: 'This already exists (for example the mobile number is already registered).' });
    }
    this.log.error(err?.stack || err);
    return res.status(500).json({ statusCode: 500, message: 'Something went wrong. Please try again.' });
  }
}
