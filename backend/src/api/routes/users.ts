import { Router, type Response } from "express";
import { authMiddleware, type AuthenticatedRequest } from "../../middleware/auth";
import UserModel from "../../models/User";

export const userRouter = Router();

// Get current profile
userRouter.get('/users/me', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = await UserModel.findOne({ clerkId: req.userId });
    if (!user) {
      return res.status(404).json({ error: 'User profile not found' });
    }
    return res.json(user);
  } catch (error) {
    console.error('[User API] Get profile error:', error);
    return res.status(500).json({ error: 'Failed to fetch user profile' });
  }
});

// Update current profile
userRouter.put('/users/me', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { firstName, lastName, username, avatar, company, role, location, website, bio } = req.body;
    const user = await UserModel.findOne({ clerkId: req.userId });
    if (!user) {
      return res.status(404).json({ error: 'User profile not found' });
    }

    if (firstName !== undefined) user.firstName = firstName;
    if (lastName !== undefined) user.lastName = lastName;
    if (username !== undefined) user.username = username;
    if (avatar !== undefined) user.avatar = avatar;
    if (company !== undefined) user.company = company;
    if (role !== undefined) user.professionalRole = role;
    if (location !== undefined) user.location = location;
    if (website !== undefined) user.website = website;
    if (bio !== undefined) user.bio = bio;

    await user.save();
    return res.json(user);
  } catch (error) {
    console.error('[User API] Update profile error:', error);
    return res.status(500).json({ error: 'Failed to update user profile' });
  }
});
