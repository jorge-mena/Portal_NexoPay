import React, { useState } from 'react';
import { Outlet } from 'react-router';
import { Sidebar } from './Sidebar';
import { Navbar } from './Navbar';
import { ChangePasswordModal } from '../common/ChangePasswordModal';

export const MainLayout: React.FC = () => {
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background">
      {/* Sidebar izquierda */}
      <Sidebar />

      {/* Contenedor principal de contenido */}
      <div className="flex flex-col flex-1 overflow-hidden relative">
        <Navbar onOpenChangePassword={() => setIsPasswordModalOpen(true)} />

        <main className="flex-1 overflow-y-auto p-8 relative z-10 bg-gradient-to-br from-background via-surface/30 to-background">
          <Outlet />
        </main>
      </div>

      {/* Modal para cambio de contraseña (compartido en todo el layout) */}
      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
      />
    </div>
  );
};
