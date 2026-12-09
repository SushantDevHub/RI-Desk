import express from 'express';
import bcrypt from 'bcryptjs';

import {
  getAllUsers,
  findUserByMobile,
  findUserById,
  addUser,
  updateUser,
  deleteUser,
} from '../utils/userStore.js';
import {
  isValidEntityStatusValue,
  getStatusesByEntity,
  slugifyStatusValue,
} from '../utils/statusStore.js';
import { getAllDesignations } from '../utils/designationStore.js';
import { dispatchEventNotification } from '../utils/eventNotificationService.js';
import { authenticate, requireAdmin } from '../middleware/verifyToken.js';

const router = express.Router();
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ─────────────────────────────────────────────
   Create employee
───────────────────────────────────────────── */

router.post('/', requireAdmin, async (req, res) => {
  try {
    const {
      name,
      email,
      mobileNumber,
      password,
      designation = '',
      status = 'active',
    } = req.body || {};

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    const cleanMobile = typeof mobileNumber === 'string' || typeof mobileNumber === 'number'
      ? String(mobileNumber).trim()
      : '';

    if (!cleanName || !cleanEmail || !cleanMobile || typeof password !== 'string' || !password) {
      return res.status(400).json({
        error: 'Name, email, mobile number and password are required.',
      });
    }

    if (cleanName.length < 2 || cleanName.length > 100) {
      return res.status(400).json({ error: 'Name must be between 2 and 100 characters.' });
    }

    if (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 150) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    if (!/^\d{10}$/.test(cleanMobile)) {
      return res.status(400).json({ error: 'Mobile number must contain exactly 10 digits.' });
    }

    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters long.' });
    }

    const existingUser = await findUserByMobile(cleanMobile);

    if (existingUser) {
      return res.status(409).json({
        error: 'An account with this mobile number already exists.',
      });
    }

    const users = await getAllUsers();

    const nextId =
      users.length > 0
        ? Math.max(...users.map((user) => Number(user.id) || 0)) + 1
        : 1;

    const activeEmployeeStatuses = await getStatusesByEntity('employee', { includeInactive: false });
    const rawEmpStatus = String(status || '').trim();
    const normalizedCreateStatus = slugifyStatusValue(
      rawEmpStatus || activeEmployeeStatuses[0]?.value || 'active'
    );
    if (activeEmployeeStatuses.length > 0) {
      if (!(await isValidEntityStatusValue('employee', normalizedCreateStatus))) {
        return res.status(400).json({ error: 'Invalid employee status.' });
      }
    } else if (rawEmpStatus && rawEmpStatus.toLowerCase() !== 'active') {
      return res.status(400).json({ error: 'No employee statuses configured in Masters.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const employee = {
      id: nextId,
      name: cleanName,
      email: cleanEmail,
      mobileNumber: cleanMobile,
      password: hashedPassword,
      role: 'employee',
      designation: String(designation || '').trim().slice(0, 100),
      status: normalizedCreateStatus,
    };

    await addUser(employee);

    void dispatchEventNotification({
      eventKey: 'new_employee_created',
      recipient: {
        name: employee.name,
        email: employee.email,
        mobileNumber: employee.mobileNumber,
      },
      data: {
        name: employee.name,
        email: employee.email,
        mobileNumber: employee.mobileNumber,
        designation: employee.designation || 'Team Member',
      },
      triggeredBy: req.user?.name || req.user?.mobileNumber || 'Admin',
    }).catch((notifErr) => {
      console.error('New employee notification failed:', notifErr);
    });

    return res.status(201).json({
      message: 'Employee created successfully.',
      user: {
        id: employee.id,
        name: employee.name,
        email: employee.email,
        mobileNumber: employee.mobileNumber,
        role: employee.role,
        designation: employee.designation || '',
        status: employee.status || 'active',
      },
    });
  } catch (error) {
    console.error(
      'Create employee error:',
      error
    );

    return res.status(500).json({
      error: 'Server error.',
    });
  }
});

/* ─────────────────────────────────────────────
   Get employees
───────────────────────────────────────────── */

router.get('/', authenticate, async (req, res) => {
  try {
    const [users, allDesignations] = await Promise.all([
      getAllUsers(),
      getAllDesignations(),
    ]);
    const designationByTitle = new Map();
    allDesignations.forEach((d) => {
      if (d.status === 'inactive') return;
      const key = String(d.title || '').trim().toLowerCase();
      if (key && !designationByTitle.has(key)) {
        designationByTitle.set(key, d);
      }
    });

    const employees = users
      .filter((user) => String(user.role || '').trim().toLowerCase() === 'employee')
      .map((user) => {
        const key = String(user.designation || '').trim().toLowerCase();
        const masterDesig = key ? designationByTitle.get(key) : null;
        return {
          id: user.id,
          name: user.name,
          email: user.email || '',
          mobileNumber: user.mobileNumber,
          role: user.role,
          designation: masterDesig ? masterDesig.title : '',
          designationCode: masterDesig ? masterDesig.code : '',
          status: String(user.status || 'active').trim().toLowerCase() || 'active',
        };
      });

    return res.json({
      employees,
    });
  } catch (error) {
    console.error(
      'Get employees error:',
      error
    );

    return res.status(500).json({
      error: 'Server error.',
    });
  }
});
/* ─────────────────────────────────────────────
   Delete employee
───────────────────────────────────────────── */

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const employeeId = Number(req.params.id);

    if (!Number.isInteger(employeeId)) {
      return res.status(400).json({
        error: 'Invalid employee ID.',
      });
    }

    const employee = await findUserById(employeeId);

    if (!employee || employee.role !== 'employee') {
      return res.status(404).json({
        error: 'Employee not found.',
      });
    }

    await deleteUser(employeeId);

    return res.json({
      message: 'Employee deleted successfully.',
    });
  } catch (error) {
    console.error('Delete employee error:', error);

    return res.status(500).json({
      error: 'Failed to delete employee.',
    });
  }
});

/* ─────────────────────────────────────────────
   Update employee
───────────────────────────────────────────── */

router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const employeeId = Number(req.params.id);
    const { name, email, mobileNumber, password, designation, status } = req.body;

    if (!Number.isInteger(employeeId)) {
      return res.status(400).json({
        error: 'Invalid employee ID.',
      });
    }

    if (!name?.trim() || !email?.trim() || !mobileNumber) {
      return res.status(400).json({
        error: 'Name, email and mobile number are required.',
      });
    }

    if (!EMAIL_REGEX.test(email.trim()) || email.trim().length > 150) {
      return res.status(400).json({
        error: 'Please enter a valid email address.',
      });
    }

    if (!/^\d{10}$/.test(String(mobileNumber))) {
      return res.status(400).json({
        error: 'Mobile number must contain exactly 10 digits.',
      });
    }

    const users = await getAllUsers();

    const employee = users.find(
      (user) =>
        Number(user.id) === employeeId &&
        user.role === 'employee'
    );

    if (!employee) {
      return res.status(404).json({
        error: 'Employee not found.',
      });
    }

    const duplicateMobile = users.find(
      (user) =>
        String(user.mobileNumber) === String(mobileNumber) &&
        Number(user.id) !== employeeId
    );

    if (duplicateMobile) {
      return res.status(409).json({
        error: 'This mobile number is already in use.',
      });
    }

    let nextUpdateStatus = employee.status || 'active';
    if (status !== undefined) {
      const normalizedStatus = slugifyStatusValue(status);
      if (!(await isValidEntityStatusValue('employee', normalizedStatus, employee.status))) {
        return res.status(400).json({ error: 'Invalid employee status.' });
      }
      nextUpdateStatus = normalizedStatus;
    }

    const updates = {
      name: name.trim(),
      email: email.trim(),
      mobileNumber: String(mobileNumber),
      designation:
        designation !== undefined
          ? String(designation).trim()
          : (employee.designation || ''),
      status: nextUpdateStatus,
    };

    const hasAdminPasswordReset = Boolean(
      password && typeof password === 'string' && password.trim()
    );
    if (hasAdminPasswordReset) {
      if (password.length < 8 || password.length > 128) {
        return res.status(400).json({
          error: 'Password must be between 8 and 128 characters long.',
        });
      }
      updates.password = await bcrypt.hash(String(password), 10);
    }

    const updatedEmployee = await updateUser(employeeId, updates);

    if (hasAdminPasswordReset && updatedEmployee) {
      void dispatchEventNotification({
        eventKey: 'admin_password_reset',
        recipient: {
          name: updatedEmployee.name,
          email: updatedEmployee.email,
          mobileNumber: updatedEmployee.mobileNumber,
        },
        data: {
          name: updatedEmployee.name,
          email: updatedEmployee.email,
          mobileNumber: updatedEmployee.mobileNumber,
        },
        triggeredBy: req.user?.name || req.user?.mobileNumber || 'Admin',
      }).catch((notifErr) => {
        console.error('Admin password reset notification failed:', notifErr);
      });
    }

    return res.json({
      message: 'Employee updated successfully.',
      employee: {
        id: updatedEmployee.id,
        name: updatedEmployee.name,
        email: updatedEmployee.email,
        mobileNumber: updatedEmployee.mobileNumber,
        role: updatedEmployee.role,
        designation: updatedEmployee.designation || '',
        status: updatedEmployee.status || 'active',
      },
    });
  } catch (error) {
    console.error('Update employee error:', error);

    return res.status(500).json({
      error: 'Failed to update employee.',
    });
  }
});

/* ─────────────────────────────────────────────
   Partial update employee (e.g. status)
───────────────────────────────────────────── */

router.patch('/:id', requireAdmin, async (req, res) => {
  try {
    const employeeId = Number(req.params.id);
    const { status, designation, name, email } = req.body;

    if (!Number.isInteger(employeeId)) {
      return res.status(400).json({ error: 'Invalid employee ID.' });
    }

    const users = await getAllUsers();
    const employee = users.find(
      (user) => Number(user.id) === employeeId && user.role === 'employee'
    );

    if (!employee) {
      return res.status(404).json({ error: 'Employee not found.' });
    }

    const updates = {};
    if (status !== undefined) {
      const normalizedPatchStatus = slugifyStatusValue(status);
      if (!(await isValidEntityStatusValue('employee', normalizedPatchStatus, employee.status))) {
        return res.status(400).json({ error: 'Invalid employee status.' });
      }
      updates.status = normalizedPatchStatus;
    }
    if (designation !== undefined) {
      updates.designation = String(designation).trim();
    }
    if (name !== undefined && name.trim()) {
      updates.name = name.trim();
    }
    if (email !== undefined && email.trim()) {
      const cleanEmail = email.trim();
      if (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 150) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      updates.email = cleanEmail;
    }

    const updatedEmployee = await updateUser(employeeId, updates);

    return res.json({
      message: 'Employee updated successfully.',
      employee: {
        id: updatedEmployee.id,
        name: updatedEmployee.name,
        email: updatedEmployee.email,
        mobileNumber: updatedEmployee.mobileNumber,
        role: updatedEmployee.role,
        designation: updatedEmployee.designation || '',
        status: updatedEmployee.status || 'active',
      },
    });
  } catch (error) {
    console.error('Patch employee error:', error);
    return res.status(500).json({ error: 'Failed to update employee.' });
  }
});

export default router;