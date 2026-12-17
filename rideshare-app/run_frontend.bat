@echo off
set "PATH=C:\Program Files\nodejs;%PATH%"
cd /d "E:\RideSharingAPP-main\RideSharing.Web"
npx ng serve --host 0.0.0.0 --port 4200 > "E:\RideSharingAPP-main\frontend.log" 2>&1
