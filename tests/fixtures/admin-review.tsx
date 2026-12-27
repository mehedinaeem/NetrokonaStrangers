import React from 'react';
import { createRoot } from 'react-dom/client';
import { AdminApp } from '../../client/src/admin/AdminApp';
import '../../client/src/styles.css';
createRoot(document.getElementById('root')!).render(
  React.createElement(AdminApp),
);
