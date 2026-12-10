import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AuditEntry, Customer, LedgerCheck, ManagerTransaction, Overview, TransactionStatus } from './models';

@Injectable({ providedIn: 'root' })
export class ManagerApiService {
  private readonly http = inject(HttpClient);

  transactions(status?: TransactionStatus): Observable<ManagerTransaction[]> {
    const params = status ? new HttpParams().set('status', status) : undefined;
    return this.http.get<ManagerTransaction[]>('/api/manager/transactions', { params });
  }

  review(id: string, decision: 'approve' | 'reject'): Observable<unknown> {
    return this.http.post(`/api/manager/transactions/${id}/${decision}`, {});
  }

  customers(): Observable<Customer[]> {
    return this.http.get<Customer[]>('/api/manager/customers');
  }

  setAccountStatus(accountId: string, status: 'active' | 'blocked'): Observable<unknown> {
    return this.http.patch(`/api/manager/accounts/${accountId}/status`, { status });
  }

  overview(): Observable<Overview> {
    return this.http.get<Overview>('/api/manager/overview');
  }

  ledgerCheck(): Observable<LedgerCheck> {
    return this.http.get<LedgerCheck>('/api/manager/ledger/check');
  }

  audit(action?: string): Observable<AuditEntry[]> {
    const params = action ? new HttpParams().set('action', action) : undefined;
    return this.http.get<AuditEntry[]>('/api/manager/audit', { params });
  }

  runScheduled(): Observable<unknown> {
    return this.http.post('/api/manager/scheduled/run', {});
  }
}
