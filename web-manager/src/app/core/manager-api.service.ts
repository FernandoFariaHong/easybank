import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Customer, ManagerTransaction, TransactionStatus } from './models';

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
}
