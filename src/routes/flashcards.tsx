import { createFileRoute, Link, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/flashcards')({ component: FlashcardsLayout });
function FlashcardsLayout() { return <Outlet />; }
