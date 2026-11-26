import { useEffect, useState } from 'react';
import type { Category } from '@radiant/shared';
import { apiRequest } from './api';

export function useOwnerCategories() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void apiRequest<Category[]>('/admin/categories', { auth: true })
      .then((rows) => {
        if (active) setCategories(rows);
      })
      .catch(() => {
        if (active) setError('Categories could not be loaded. Reload to try again.');
      });
    return () => {
      active = false;
    };
  }, []);
  return { categories, error };
}
