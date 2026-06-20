import express, { Response, Request } from "express"
import dotenv from "dotenv"
import http from "http"
import cors from "cors"
import { SocketEvent, SocketId } from "./types/socket"
import { USER_CONNECTION_STATUS, User } from "./types/user"
import { Server, Socket } from "socket.io"
import path from "path"

dotenv.config()

const app = express()

app.use(express.json())

app.use(cors())

app.use(express.static(path.join(__dirname, "public"))) // Serve static files

const server = http.createServer(app)
const io = new Server(server, {
	cors: {
		origin: "*",
	},
	maxHttpBufferSize: 1e8,
	pingTimeout: 60000,
})

let userSocketMap: User[] = []

const ROOM_CLEANUP_INTERVAL = 5 * 60 * 1000
const ROOM_EXPIRY_TIME = 60 * 60 * 1000
const MAX_CHAT_HISTORY = 500

interface ChatMessage {
	id: string
	message: string
	username: string
	timestamp: string
}

interface RoomState {
	fileStructure: any
	openFiles: any[]
	activeFile: any
	drawingData: any
	chatHistory: ChatMessage[]
	lastUpdated: number
	lastContentAt: number
	lastHeartbeatAt: number
}

const roomStates: Record<string, RoomState> = {}

function touchRoomContent(roomId: string) {
	if (roomStates[roomId]) {
		const now = Date.now()
		roomStates[roomId].lastContentAt = now
		roomStates[roomId].lastHeartbeatAt = now
	}
}

function touchRoomHeartbeat(roomId: string) {
	if (roomStates[roomId]) {
		roomStates[roomId].lastHeartbeatAt = Date.now()
	}
}

function cleanupExpiredRooms() {
	const now = Date.now()
	const expiredRooms: string[] = []

	for (const [roomId, state] of Object.entries(roomStates)) {
		const usersInRoom = getUsersInRoom(roomId)
		const noContentForTooLong = now - state.lastContentAt > ROOM_EXPIRY_TIME
		const noHeartbeatForTooLong = now - state.lastHeartbeatAt > ROOM_EXPIRY_TIME
		const roomEmpty = usersInRoom.length === 0

		const shouldExpire =
			(roomEmpty && noContentForTooLong) ||
			(roomEmpty &&
				state.fileStructure === null &&
				state.drawingData === null &&
				noHeartbeatForTooLong)

		if (shouldExpire) {
			expiredRooms.push(roomId)
		}
	}

	for (const roomId of expiredRooms) {
		console.log(`[Cleanup] Removing expired room state: ${roomId}`)
		delete roomStates[roomId]
	}

	if (expiredRooms.length > 0) {
		console.log(
			`[Cleanup] Removed ${expiredRooms.length} expired rooms. Active rooms: ${Object.keys(roomStates).length}`
		)
	}
}

setInterval(cleanupExpiredRooms, ROOM_CLEANUP_INTERVAL)
console.log(
	`[Cleanup] Room cleanup started: interval=${ROOM_CLEANUP_INTERVAL / 1000}s, expiry=${ROOM_EXPIRY_TIME / 1000}s`
)

// Function to get all users in a room
function getUsersInRoom(roomId: string): User[] {
	return userSocketMap.filter((user) => user.roomId == roomId)
}

// Function to get room id by socket id
function getRoomId(socketId: SocketId): string | null {
	const roomId = userSocketMap.find(
		(user) => user.socketId === socketId
	)?.roomId

	if (!roomId) {
		console.error("Room ID is undefined for socket ID:", socketId)
		return null
	}
	return roomId
}

function getUserBySocketId(socketId: SocketId): User | null {
	const user = userSocketMap.find((user) => user.socketId === socketId)
	if (!user) {
		console.error("User not found for socket ID:", socketId)
		return null
	}
	return user
}

function initRoomState(roomId: string) {
	if (!roomStates[roomId]) {
		const now = Date.now()
		roomStates[roomId] = {
			fileStructure: null,
			openFiles: [],
			activeFile: null,
			drawingData: null,
			chatHistory: [],
			lastUpdated: now,
			lastContentAt: now,
			lastHeartbeatAt: now,
		}
	}
}

function addChatMessage(roomId: string, message: ChatMessage) {
	initRoomState(roomId)
	roomStates[roomId].chatHistory.push(message)
	if (roomStates[roomId].chatHistory.length > MAX_CHAT_HISTORY) {
		roomStates[roomId].chatHistory = roomStates[roomId].chatHistory.slice(
			-MAX_CHAT_HISTORY
		)
	}
	touchRoomContent(roomId)
}

function updateRoomFileState(roomId: string, fileStructure: any, openFiles: any[], activeFile: any) {
	initRoomState(roomId)
	roomStates[roomId].fileStructure = fileStructure
	roomStates[roomId].openFiles = openFiles
	roomStates[roomId].activeFile = activeFile
	roomStates[roomId].lastUpdated = Date.now()
	touchRoomContent(roomId)
}

function updateRoomDrawingState(roomId: string, drawingData: any) {
	initRoomState(roomId)
	roomStates[roomId].drawingData = drawingData
	roomStates[roomId].lastUpdated = Date.now()
	touchRoomContent(roomId)
}

// Get room state
function getRoomState(roomId: string): RoomState | null {
	return roomStates[roomId] || null
}

// Check if a socket is still connected
function isSocketConnected(socketId: SocketId): boolean {
	return io.sockets.sockets.has(socketId)
}

// Forcefully remove user by username from room
function removeUserByUsername(roomId: string, username: string): User | null {
	const userIndex = userSocketMap.findIndex(
		(u) => u.roomId === roomId && u.username === username
	)
	if (userIndex === -1) return null

	const removedUser = userSocketMap[userIndex]
	const oldSocketId = removedUser.socketId

	// Disconnect the old socket if it's still connected
	if (isSocketConnected(oldSocketId)) {
		const oldSocket = io.sockets.sockets.get(oldSocketId)
		if (oldSocket) {
			oldSocket.leave(roomId)
			oldSocket.disconnect(true)
		}
	}

	userSocketMap.splice(userIndex, 1)
	return removedUser
}

io.on("connection", (socket: Socket) => {
	// Handle user actions
	socket.on(SocketEvent.JOIN_REQUEST, ({ roomId, username }) => {
		initRoomState(roomId)
		touchRoomHeartbeat(roomId)

		// Check is username exist in the room
		const existingUsers = getUsersInRoom(roomId).filter(
			(u) => u.username === username
		)

		if (existingUsers.length > 0) {
			// For each existing user with the same username, check if socket is still alive
			for (const existingUser of existingUsers) {
				if (!isSocketConnected(existingUser.socketId)) {
					// Dead connection, clean it up
					userSocketMap = userSocketMap.filter(
						(u) => u.socketId !== existingUser.socketId
					)
				} else {
					// Live connection with same username - kick the old one
					removeUserByUsername(roomId, username)
					// Notify other users that old user left
					socket.broadcast.to(roomId).emit(SocketEvent.USER_DISCONNECTED, {
						user: existingUser,
					})
				}
			}
		}

		const user = {
			username,
			roomId,
			status: USER_CONNECTION_STATUS.ONLINE,
			cursorPosition: 0,
			typing: false,
			socketId: socket.id,
			currentFile: null,
		}
		userSocketMap.push(user)
		socket.join(roomId)

		const roomState = getRoomState(roomId)
		const users = getUsersInRoom(roomId)

		// Send JOIN_ACCEPTED with room state if available
		io.to(socket.id).emit(SocketEvent.JOIN_ACCEPTED, {
			user,
			users,
			roomState,
		})

		// Broadcast to other users
		socket.broadcast.to(roomId).emit(SocketEvent.USER_JOINED, { user })
	})

	socket.on("disconnecting", () => {
		const user = getUserBySocketId(socket.id)
		if (!user) return
		const roomId = user.roomId
		touchRoomHeartbeat(roomId)

		if (user.typing) {
			const nonTypingUser = { ...user, typing: false }
			userSocketMap = userSocketMap.map((u) =>
				u.socketId === socket.id ? nonTypingUser : u
			)
			socket.broadcast.to(roomId).emit(SocketEvent.TYPING_PAUSE, { user: nonTypingUser })
		}

		socket.broadcast
			.to(roomId)
			.emit(SocketEvent.USER_DISCONNECTED, { user })
		userSocketMap = userSocketMap.filter((u) => u.socketId !== socket.id)
		socket.leave(roomId)
	})

	// Handle file actions
	socket.on(
		SocketEvent.SYNC_FILE_STRUCTURE,
		({ fileStructure, openFiles, activeFile, socketId }) => {
			const sourceRoomId = getRoomId(socket.id)
			if (sourceRoomId) {
				updateRoomFileState(sourceRoomId, fileStructure, openFiles, activeFile)
			}

			io.to(socketId).emit(SocketEvent.SYNC_FILE_STRUCTURE, {
				fileStructure,
				openFiles,
				activeFile,
			})
		}
	)

	socket.on(
		SocketEvent.DIRECTORY_CREATED,
		({ parentDirId, newDirectory }) => {
			const roomId = getRoomId(socket.id)
			if (!roomId) return
			touchRoomContent(roomId)
			socket.broadcast.to(roomId).emit(SocketEvent.DIRECTORY_CREATED, {
				parentDirId,
				newDirectory,
			})
		}
	)

	socket.on(SocketEvent.DIRECTORY_UPDATED, ({ dirId, children }) => {
		const roomId = getRoomId(socket.id)
		if (!roomId) return
		touchRoomContent(roomId)
		socket.broadcast.to(roomId).emit(SocketEvent.DIRECTORY_UPDATED, {
			dirId,
			children,
		})
	})

	socket.on(SocketEvent.DIRECTORY_RENAMED, ({ dirId, newName }) => {
		const roomId = getRoomId(socket.id)
		if (!roomId) return
		touchRoomContent(roomId)
		socket.broadcast.to(roomId).emit(SocketEvent.DIRECTORY_RENAMED, {
			dirId,
			newName,
		})
	})

	socket.on(SocketEvent.DIRECTORY_DELETED, ({ dirId }) => {
		const roomId = getRoomId(socket.id)
		if (!roomId) return
		touchRoomContent(roomId)
		socket.broadcast
			.to(roomId)
			.emit(SocketEvent.DIRECTORY_DELETED, { dirId })
	})

	socket.on(SocketEvent.FILE_CREATED, ({ parentDirId, newFile }) => {
		const roomId = getRoomId(socket.id)
		if (!roomId) return
		touchRoomContent(roomId)
		socket.broadcast
			.to(roomId)
			.emit(SocketEvent.FILE_CREATED, { parentDirId, newFile })
	})

	socket.on(SocketEvent.FILE_UPDATED, ({ fileId, newContent }) => {
		const roomId = getRoomId(socket.id)
		if (!roomId) return
		touchRoomContent(roomId)
		socket.broadcast.to(roomId).emit(SocketEvent.FILE_UPDATED, {
			fileId,
			newContent,
		})
	})

	socket.on(SocketEvent.FILE_RENAMED, ({ fileId, newName }) => {
		const roomId = getRoomId(socket.id)
		if (!roomId) return
		touchRoomContent(roomId)
		socket.broadcast.to(roomId).emit(SocketEvent.FILE_RENAMED, {
			fileId,
			newName,
		})
	})

	socket.on(SocketEvent.FILE_DELETED, ({ fileId }) => {
		const roomId = getRoomId(socket.id)
		if (!roomId) return
		touchRoomContent(roomId)
		socket.broadcast.to(roomId).emit(SocketEvent.FILE_DELETED, { fileId })
	})

	// Handle user status
	socket.on(SocketEvent.USER_OFFLINE, ({ socketId }) => {
		userSocketMap = userSocketMap.map((user) => {
			if (user.socketId === socketId) {
				return { ...user, status: USER_CONNECTION_STATUS.OFFLINE }
			}
			return user
		})
		const roomId = getRoomId(socketId)
		if (!roomId) return
		touchRoomHeartbeat(roomId)
		socket.broadcast.to(roomId).emit(SocketEvent.USER_OFFLINE, { socketId })
	})

	socket.on(SocketEvent.USER_ONLINE, ({ socketId }) => {
		userSocketMap = userSocketMap.map((user) => {
			if (user.socketId === socketId) {
				return { ...user, status: USER_CONNECTION_STATUS.ONLINE }
			}
			return user
		})
		const roomId = getRoomId(socketId)
		if (!roomId) return
		touchRoomHeartbeat(roomId)
		socket.broadcast.to(roomId).emit(SocketEvent.USER_ONLINE, { socketId })
	})

	// Handle chat actions
	socket.on(SocketEvent.SEND_MESSAGE, ({ message }: { message: ChatMessage }) => {
		const roomId = getRoomId(socket.id)
		if (!roomId) return
		addChatMessage(roomId, message)
		socket.broadcast
			.to(roomId)
			.emit(SocketEvent.RECEIVE_MESSAGE, { message })
	})

	// Handle cursor position and selection
	socket.on(SocketEvent.TYPING_START, ({ cursorPosition, selectionStart, selectionEnd }) => {
		userSocketMap = userSocketMap.map((user) => {
			if (user.socketId === socket.id) {
				return {
					...user,
					typing: true,
					cursorPosition,
					selectionStart,
					selectionEnd
				}
			}
			return user
		})
		const user = getUserBySocketId(socket.id)
		if (!user) return
		const roomId = user.roomId
		touchRoomHeartbeat(roomId)
		socket.broadcast.to(roomId).emit(SocketEvent.TYPING_START, { user })
	})

	socket.on(SocketEvent.TYPING_PAUSE, () => {
		userSocketMap = userSocketMap.map((user) => {
			if (user.socketId === socket.id) {
				return { ...user, typing: false }
			}
			return user
		})
		const user = getUserBySocketId(socket.id)
		if (!user) return
		const roomId = user.roomId
		touchRoomHeartbeat(roomId)
		socket.broadcast.to(roomId).emit(SocketEvent.TYPING_PAUSE, { user })
	})

	// Handle cursor movement without typing
	socket.on(SocketEvent.CURSOR_MOVE, ({ cursorPosition, selectionStart, selectionEnd }) => {
		userSocketMap = userSocketMap.map((user) => {
			if (user.socketId === socket.id) {
				return {
					...user,
					cursorPosition,
					selectionStart,
					selectionEnd
				}
			}
			return user
		})
		const user = getUserBySocketId(socket.id)
		if (!user) return
		const roomId = user.roomId
		touchRoomHeartbeat(roomId)
		socket.broadcast.to(roomId).emit(SocketEvent.CURSOR_MOVE, { user })
	})

	socket.on(SocketEvent.REQUEST_DRAWING, () => {
		const roomId = getRoomId(socket.id)
		if (!roomId) return
		touchRoomHeartbeat(roomId)

		const roomState = getRoomState(roomId)
		if (roomState && roomState.drawingData && Object.keys(roomState.drawingData).length > 0) {
			io.to(socket.id).emit(SocketEvent.SYNC_DRAWING, {
				drawingData: roomState.drawingData,
			})
			return
		}

		socket.broadcast
			.to(roomId)
			.emit(SocketEvent.REQUEST_DRAWING, { socketId: socket.id })
	})

	socket.on(SocketEvent.SYNC_DRAWING, ({ drawingData, socketId }) => {
		const sourceRoomId = socketId ? getRoomId(socketId) : getRoomId(socket.id)
		if (sourceRoomId) {
			updateRoomDrawingState(sourceRoomId, drawingData)
		}

		if (socketId) {
			socket.broadcast
				.to(socketId)
				.emit(SocketEvent.SYNC_DRAWING, { drawingData })
		}
	})

	socket.on(SocketEvent.DRAWING_UPDATE, ({ snapshot, drawingSnapshot }) => {
		const roomId = getRoomId(socket.id)
		if (!roomId) return

		if (drawingSnapshot) {
			updateRoomDrawingState(roomId, drawingSnapshot)
		}

		socket.broadcast.to(roomId).emit(SocketEvent.DRAWING_UPDATE, {
			snapshot,
		})
	})
})

const PORT = process.env.PORT || 3000

app.get("/", (req: Request, res: Response) => {
	// Send the index.html file
	res.sendFile(path.join(__dirname, "..", "public", "index.html"))
})

server.listen(PORT, () => {
	console.log(`Listening on port ${PORT}`)
})
