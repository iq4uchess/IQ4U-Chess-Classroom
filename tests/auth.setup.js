import { test as setup, expect } from '@playwright/test';
import dotenv from 'dotenv';
dotenv.config();

const adminFile = 'playwright/.auth/admin.json';
const studentFile = 'playwright/.auth/student.json';

setup('authenticate as admin', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Email').fill(process.env.VITE_ADMIN_EMAIL);
  await page.getByPlaceholder('Password').fill(process.env.VITE_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL('**/#/?teacherView=1');
  await expect(page.getByRole('button', { name: 'Admin' })).toBeVisible();
  await page.context().storageState({ path: adminFile });
});

setup('authenticate as student', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Email').fill(process.env.VITE_STUDENT_EMAIL);
  await page.getByPlaceholder('Password').fill(process.env.VITE_STUDENT_PASSWORD);
  await page.getByRole('button', { name: 'Login' }).click();
  await page.waitForURL('**/#/?studentView=1');
  await expect(page.getByRole('button', { name: 'Play Online' })).toBeVisible();
  await page.context().storageState({ path: studentFile });
});
