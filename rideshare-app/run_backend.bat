@echo off
set "PATH=C:\Users\HHC\AppData\Local\Microsoft\dotnet;C:\Program Files\nodejs;%PATH%"
cd /d "E:\RideSharingAPP-main\src\RideSharing.API"
dotnet run --launch-profile http > "E:\RideSharingAPP-main\backend.log" 2>&1
