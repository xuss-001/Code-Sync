import { DrawingData } from "@/types/app"
import {
    SocketContext as SocketContextType,
    SocketEvent,
    SocketId,
} from "@/types/socket"
import { RemoteUser, USER_STATUS, User } from "@/types/user"
import {
    ReactNode,
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
} from "react"
import { toast } from "react-hot-toast"
import { Socket, io } from "socket.io-client"
import { useAppContext } from "./AppContext"

const SocketContext = createContext<SocketContextType | null>(null)

export const useSocket = (): SocketContextType => {
    const context = useContext(SocketContext)
    if (!context) {
        throw new Error("useSocket must be used within a SocketProvider")
    }
    return context
}

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || "http://localhost:3000"
const CONNECTION_TOAST_ID = "connection-status-toast"
const SYNC_TOAST_ID = "sync-data-toast"

const SocketProvider = ({ children }: { children: ReactNode }) => {
    const {
        users,
        setUsers,
        setStatus,
        setCurrentUser,
        drawingData,
        setDrawingData,
        currentUser,
    } = useAppContext()
    const socket: Socket = useMemo(
        () =>
            io(BACKEND_URL, {
                reconnectionAttempts: 10,
                reconnectionDelay: 1000,
                reconnectionDelayMax: 5000,
            }),
        [],
    )

    const handleError = useCallback(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (err: any) => {
            console.log("socket error", err)
            setStatus(USER_STATUS.CONNECTION_FAILED)
            toast.dismiss(CONNECTION_TOAST_ID)
            toast.error("Failed to connect to the server", {
                id: CONNECTION_TOAST_ID,
            })
        },
        [setStatus],
    )

    const handleUsernameExist = useCallback(() => {
        toast.dismiss(CONNECTION_TOAST_ID)
        setStatus(USER_STATUS.INITIAL)
        toast.error(
            "The username you chose already exists in the room. Please choose a different username.",
        )
    }, [setStatus])

    const handleJoiningAccept = useCallback(
        ({
            user,
            users,
            roomState,
        }: {
            user: User
            users: RemoteUser[]
            roomState?: {
                fileStructure: any
                openFiles: any[]
                activeFile: any
                drawingData: any
                lastUpdated: number
            }
        }) => {
            setCurrentUser(user)
            setUsers(users)
            toast.dismiss(CONNECTION_TOAST_ID)
            toast.dismiss(SYNC_TOAST_ID)
            setStatus(USER_STATUS.JOINED)

            const hasServerFileState =
                roomState?.fileStructure !== null &&
                roomState?.fileStructure !== undefined
            const hasServerDrawingState =
                roomState?.drawingData !== null &&
                roomState?.drawingData !== undefined &&
                Object.keys(roomState.drawingData).length > 0
            const isAloneInRoom = users.length === 1

            if (isAloneInRoom && !hasServerFileState) {
                toast(
                    "You are the only one in this room. Start coding or invite collaborators!",
                    { id: SYNC_TOAST_ID, icon: "👋", duration: 4000 },
                )
            } else if (users.length > 1 && !hasServerFileState) {
                toast.loading("Syncing data, please wait...", { id: SYNC_TOAST_ID })
            }

            if (hasServerDrawingState) {
                setDrawingData(roomState!.drawingData)
            } else if (users.length > 1) {
                socket.emit(SocketEvent.REQUEST_DRAWING)
            }
        },
        [setCurrentUser, setDrawingData, setStatus, setUsers, socket],
    )

    const handleUserLeft = useCallback(
        ({ user }: { user: User }) => {
            toast.success(`${user.username} left the room`)
            setUsers(users.filter((u: User) => u.username !== user.username))
        },
        [setUsers, users],
    )

    const handleRequestDrawing = useCallback(
        ({ socketId }: { socketId: SocketId }) => {
            socket.emit(SocketEvent.SYNC_DRAWING, { socketId, drawingData })
        },
        [drawingData, socket],
    )

    const handleDrawingSync = useCallback(
        ({ drawingData }: { drawingData: DrawingData }) => {
            setDrawingData(drawingData)
            toast.dismiss(SYNC_TOAST_ID)
        },
        [setDrawingData],
    )

    const handleDisconnect = useCallback(() => {
        setStatus(USER_STATUS.DISCONNECTED)
        toast.dismiss(SYNC_TOAST_ID)
        toast.loading("Connection lost. Reconnecting...", {
            id: CONNECTION_TOAST_ID,
        })
    }, [setStatus])

    const handleReconnect = useCallback(() => {
        if (currentUser.username && currentUser.roomId) {
            toast.loading("Reconnected. Rejoining room...", {
                id: CONNECTION_TOAST_ID,
            })
            setStatus(USER_STATUS.ATTEMPTING_JOIN)
            socket.emit(SocketEvent.JOIN_REQUEST, {
                username: currentUser.username,
                roomId: currentUser.roomId,
            })
        }
    }, [currentUser, socket, setStatus])

    const handleReconnectAttempt = useCallback((attemptNumber: number) => {
        toast.loading(`Reconnecting... Attempt ${attemptNumber}/10`, {
            id: CONNECTION_TOAST_ID,
        })
    }, [])

    const handleReconnectFailed = useCallback(() => {
        setStatus(USER_STATUS.CONNECTION_FAILED)
        toast.dismiss(CONNECTION_TOAST_ID)
        toast.error("Failed to reconnect after 10 attempts. Please refresh the page.", {
            id: CONNECTION_TOAST_ID,
        })
    }, [setStatus])

    useEffect(() => {
        socket.on("connect_error", handleError)
        socket.on("connect_failed", handleError)
        socket.on(SocketEvent.USERNAME_EXISTS, handleUsernameExist)
        socket.on(SocketEvent.JOIN_ACCEPTED, handleJoiningAccept)
        socket.on(SocketEvent.USER_DISCONNECTED, handleUserLeft)
        socket.on(SocketEvent.REQUEST_DRAWING, handleRequestDrawing)
        socket.on(SocketEvent.SYNC_DRAWING, handleDrawingSync)
        socket.on("disconnect", handleDisconnect)
        socket.on("reconnect", handleReconnect)
        socket.on("reconnect_attempt", handleReconnectAttempt)
        socket.on("reconnect_failed", handleReconnectFailed)

        return () => {
            socket.off("connect_error")
            socket.off("connect_failed")
            socket.off(SocketEvent.USERNAME_EXISTS)
            socket.off(SocketEvent.JOIN_ACCEPTED)
            socket.off(SocketEvent.USER_DISCONNECTED)
            socket.off(SocketEvent.REQUEST_DRAWING)
            socket.off(SocketEvent.SYNC_DRAWING)
            socket.off("disconnect", handleDisconnect)
            socket.off("reconnect", handleReconnect)
            socket.off("reconnect_attempt", handleReconnectAttempt)
            socket.off("reconnect_failed", handleReconnectFailed)
        }
    }, [
        handleDrawingSync,
        handleError,
        handleJoiningAccept,
        handleRequestDrawing,
        handleUserLeft,
        handleUsernameExist,
        handleDisconnect,
        handleReconnect,
        handleReconnectAttempt,
        handleReconnectFailed,
        setUsers,
        socket,
    ])

    return (
        <SocketContext.Provider
            value={{
                socket,
            }}
        >
            {children}
        </SocketContext.Provider>
    )
}

export { SocketProvider }
export default SocketContext
